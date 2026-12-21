"""
Official NDMA SACHET CAP Alert Collector
----------------------------------------
Fetches live verified multi-hazard alerts from the Government of India
NDMA SACHET portal: https://sachet.ndma.gov.in/cap_public_website/FetchAllAlertDetails
Caches responses for 60 seconds to stay polite to the public endpoint.
"""

from __future__ import annotations

import math
import time
from typing import Dict, List, Optional, Tuple

import requests

SACHET_URL = "https://sachet.ndma.gov.in/cap_public_website/FetchAllAlertDetails"
CACHE_TTL_SEC = 60

_cache: Dict = {"ts": 0.0, "alerts": []}


def _parse_centroid(raw: object) -> Optional[Tuple[float, float]]:
    if not raw:
        return None
    s = str(raw).strip()
    parts = [p.strip() for p in s.replace(" ", ",").split(",") if p.strip()]
    if len(parts) < 2:
        return None
    try:
        a = float(parts[0])
        b = float(parts[1])
        # India latitude ~6..38, longitude ~68..98 -> detect order safely
        if 6.0 <= a <= 38.0 and 68.0 <= b <= 98.0:
            return (a, b)
        if 68.0 <= a <= 98.0 and 6.0 <= b <= 38.0:
            return (b, a)
        return (a, b)
    except ValueError:
        return None


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def fetch_sachet_alerts(lat: Optional[float] = None, lon: Optional[float] = None) -> Dict:
    now = time.time()
    if now - _cache["ts"] > CACHE_TTL_SEC or not _cache["alerts"]:
        try:
            res = requests.get(SACHET_URL, timeout=9)
            if res.status_code == 200:
                raw_list = res.json()
                if isinstance(raw_list, list):
                    normalized: List[Dict] = []
                    for item in raw_list:
                        coords = _parse_centroid(item.get("centroid"))
                        normalized.append({
                            "id": str(item.get("identifier") or item.get("alert_id_sdma_autoinc") or len(normalized)),
                            "eventType": str(item.get("disaster_type") or "Weather Event").strip(),
                            "severity": str(item.get("severity") or "WATCH").strip().upper(),
                            "severityLevel": str(item.get("severity_level") or "").strip(),
                            "severityColor": str(item.get("severity_color") or "").strip(),
                            "area": str(item.get("area_description") or "India").strip(),
                            "message": str(item.get("warning_message") or "").strip(),
                            "startTime": str(item.get("effective_start_time") or "").strip(),
                            "endTime": str(item.get("effective_end_time") or "").strip(),
                            "source": str(item.get("alert_source") or "NDMA SACHET").strip(),
                            "lat": round(coords[0], 4) if coords else None,
                            "lon": round(coords[1], 4) if coords else None,
                        })
                    _cache["ts"] = now
                    _cache["alerts"] = normalized
        except Exception:
            # Return stale cache if endpoint temporarily unreachable
            pass

    alerts = [dict(a) for a in _cache["alerts"]]
    if lat is not None and lon is not None:
        for a in alerts:
            if a["lat"] is not None and a["lon"] is not None:
                a["distanceKm"] = round(_haversine_km(lat, lon, a["lat"], a["lon"]), 1)
            else:
                a["distanceKm"] = None
        alerts.sort(key=lambda x: x["distanceKm"] if x["distanceKm"] is not None else 99999.0)

    return {
        "ok": len(alerts) > 0,
        "source": "NDMA SACHET (sachet.ndma.gov.in)",
        "fetchedAt": int((_cache["ts"] or now) * 1000),
        "count": len(alerts),
        "alerts": alerts,
    }
