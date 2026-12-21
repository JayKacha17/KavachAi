"""
KavachAI Python ML & Multi-Agent HTTP Server
--------------------------------------------
Runs on http://127.0.0.1:8000 with zero heavy framework dependencies.
Endpoints:
  GET  /health          -> model version & real holdout accuracy/F1/RMSE/R2 metrics
  POST /train           -> retrains ML models and updates trained_weights.json
  POST /agents/analyze  -> runs full live 4-agent pipeline on ANY { lat, lon, label, reports }
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from agents import run_multi_agent_pipeline
from india_monitor import fetch_india_overview
from ml_models import save_weights, train_all_models
from sachet_client import fetch_sachet_alerts

# Coordinator Auth (override with environment variables in production)
ADMIN_ID = os.environ.get("KAVACH_ADMIN_ID", "admin")
ADMIN_PASSWORD = os.environ.get("KAVACH_ADMIN_PASSWORD", "Kavach@2026")
AUTH_SALT = os.environ.get("KAVACH_AUTH_SALT", "kavach_ai_salt_v1_2026").encode("utf-8")
ADMIN_PASS_HASH = hashlib.pbkdf2_hmac("sha256", ADMIN_PASSWORD.encode("utf-8"), AUTH_SALT, 100000).hex()

SESSION_TTL_SEC = 2 * 60 * 60
_sessions: dict[str, dict] = {}
_failed_attempts: dict[str, list[float]] = {}


def _verify_credentials(user_id: str, password: str) -> bool:
    id_ok = hmac.compare_digest(user_id.strip(), ADMIN_ID)
    pw_hash = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), AUTH_SALT, 100000).hex()
    pw_ok = hmac.compare_digest(pw_hash, ADMIN_PASS_HASH)
    return id_ok and pw_ok


def _create_session(user_id: str) -> dict:
    token = secrets.token_urlsafe(32)
    expires_at = time.time() + SESSION_TTL_SEC
    _sessions[token] = {"userId": user_id, "expiresAt": expires_at}
    return {"token": token, "userId": user_id, "expiresAt": int(expires_at * 1000)}


def _get_session(token: str) -> dict | None:
    if not token:
        return None
    sess = _sessions.get(token)
    if not sess:
        return None
    if time.time() > sess["expiresAt"]:
        _sessions.pop(token, None)
        return None
    return sess

ROOT = Path(__file__).resolve().parent
WEIGHTS_PATH = ROOT / "trained_weights.json"
WEB_WEIGHTS_PATH = ROOT.parent / "web" / "src" / "lib" / "trainedWeights.json"


def load_or_train_weights() -> dict:
    if WEIGHTS_PATH.exists():
        return json.loads(WEIGHTS_PATH.read_text(encoding="utf-8"))
    w = train_all_models()
    save_weights(w, [WEIGHTS_PATH, WEB_WEIGHTS_PATH])
    return w


WEIGHTS = load_or_train_weights()


class KavachHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self) -> None:
        self._send_json(204, {})

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            self._send_json(200, {
                "ok": True,
                "engine": "PYTHON_ML_SERVER",
                "schema": WEIGHTS["schema"],
                "trainedAt": WEIGHTS["trainedAt"],
                "metrics": {
                    "classifiers": {k: v["metrics"] for k, v in WEIGHTS["classifiers"].items()},
                    "aqiNext24h": WEIGHTS["regressors"]["aqiNext24h"]["metrics"],
                },
            })
            return
        if parsed.path == "/sachet":
            qs = parse_qs(parsed.query)
            lat = float(qs["lat"][0]) if "lat" in qs and qs["lat"][0] else None
            lon = float(qs["lon"][0]) if "lon" in qs and qs["lon"][0] else None
            self._send_json(200, fetch_sachet_alerts(lat=lat, lon=lon))
            return
        if parsed.path == "/india/overview":
            self._send_json(200, fetch_india_overview(WEIGHTS))
            return
        if parsed.path == "/auth/session":
            auth_header = self.headers.get("Authorization", "")
            token = auth_header[7:].strip() if auth_header.startswith("Bearer ") else ""
            sess = _get_session(token)
            if not sess:
                self._send_json(401, {"authenticated": False})
                return
            self._send_json(200, {
                "authenticated": True,
                "userId": sess["userId"],
                "expiresAt": int(sess["expiresAt"] * 1000),
            })
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        global WEIGHTS
        length = int(self.headers.get("Content-Length", "0") or 0)
        body = self.rfile.read(length) if length > 0 else b"{}"
        try:
            data = json.loads(body.decode("utf-8"))
        except Exception:
            self._send_json(400, {"error": "Invalid JSON body"})
            return

        if self.path == "/auth/login":
            client_ip = self.client_address[0] if self.client_address else "local"
            now = time.time()
            recent = [t for t in _failed_attempts.get(client_ip, []) if now - t < 60]
            if len(recent) >= 5:
                self._send_json(429, {"ok": False, "error": "Too many failed attempts. Wait 60 seconds."})
                return
            user_id = str(data.get("id", ""))
            password = str(data.get("password", ""))
            if not _verify_credentials(user_id, password):
                recent.append(now)
                _failed_attempts[client_ip] = recent
                self._send_json(401, {"ok": False, "error": "Invalid Coordinator ID or password."})
                return
            _failed_attempts.pop(client_ip, None)
            sess = _create_session(user_id.strip())
            self._send_json(200, {"ok": True, **sess})
            return

        if self.path == "/auth/logout":
            auth_header = self.headers.get("Authorization", "")
            token = auth_header[7:].strip() if auth_header.startswith("Bearer ") else ""
            _sessions.pop(token, None)
            self._send_json(200, {"ok": True})
            return

        if self.path == "/train":
            auth_header = self.headers.get("Authorization", "")
            token = auth_header[7:].strip() if auth_header.startswith("Bearer ") else ""
            if not _get_session(token):
                self._send_json(401, {"error": "Coordinator login required."})
                return
            WEIGHTS = train_all_models(seed=int(data.get("seed", 42)))
            save_weights(WEIGHTS, [WEIGHTS_PATH, WEB_WEIGHTS_PATH])
            self._send_json(200, {
                "ok": True,
                "trainedAt": WEIGHTS["trainedAt"],
                "metrics": {
                    "classifiers": {k: v["metrics"] for k, v in WEIGHTS["classifiers"].items()},
                    "aqiNext24h": WEIGHTS["regressors"]["aqiNext24h"]["metrics"],
                },
            })
            return

        if self.path == "/agents/analyze":
            try:
                lat = float(data["lat"])
                lon = float(data["lon"])
            except Exception:
                self._send_json(400, {"error": "Body must include numeric lat and lon"})
                return
            label = str(data.get("label") or f"{lat:.3f}, {lon:.3f}")
            reports = data.get("reports") if isinstance(data.get("reports"), list) else []
            sensor_override = data.get("sensorOverride") if isinstance(data.get("sensorOverride"), dict) else None
            try:
                result = run_multi_agent_pipeline(lat, lon, label, WEIGHTS, reports, sensor_override)
                self._send_json(200, result)
            except Exception as exc:
                self._send_json(502, {"error": str(exc)})
            return

        self._send_json(404, {"error": "Not found"})

    def log_message(self, format: str, *args) -> None:
        print(f"[KavachAI-ML] {format % args}")


if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8000"))
    print(f"KavachAI Python ML Server listening on http://{host}:{port}")
    ThreadingHTTPServer((host, port), KavachHandler).serve_forever()
