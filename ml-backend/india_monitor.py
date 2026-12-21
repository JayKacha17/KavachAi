"""
All-India Climate, Hazard Probability & Pattern Monitor
-------------------------------------------------------
Queries live Open-Meteo Forecast + Air Quality across 12 representative
Indian regions in one batched call, runs the trained ML classifiers and
AQI 24h regressor on each, detects human-readable pattern tags, and merges
live NDMA SACHET national alerts. Cached for 120 seconds.
"""

from __future__ import annotations

import math
import time
from typing import Dict, List

import requests

from ml_models import FEATURE_NAMES, predict_logistic
from sachet_client import fetch_sachet_alerts

INDIA_MONITOR_POINTS = [
    ("DEL", "Delhi NCR", "North", 28.6139, 77.2090),
    ("MUM", "Mumbai", "West", 19.0760, 72.8777),
    ("JAL", "Jalgaon (North MH)", "West", 21.0077, 75.5626),
    ("JAI", "Jaipur", "North-West", 26.9124, 75.7873),
    ("LKO", "Lucknow", "North", 26.8467, 80.9462),
    ("CHD", "Chandigarh", "North", 30.7333, 76.7794),
    ("BPL", "Bhopal", "Central", 23.2599, 77.4126),
    ("AMD", "Ahmedabad", "West", 23.0225, 72.5714),
    ("KOL", "Kolkata", "East", 22.5726, 88.3639),
    ("GAU", "Guwahati", "North-East", 26.1445, 91.7362),
    ("HYD", "Hyderabad", "South", 17.3850, 78.4867),
    ("CHN", "Chennai", "South-Coast", 13.0827, 80.2707),
]

CACHE_TTL_SEC = 120
_india_cache: Dict = {"ts": 0.0, "payload": None}


def _risk_level(prob: float) -> str:
    if prob >= 0.72:
        return "CRITICAL"
    if prob >= 0.45:
        return "ELEVATED"
    return "LOW"


def _heat_index(temp_c: float, hum_pct: float) -> float:
    return round(temp_c + 0.33 * (hum_pct / 100.0) * 6.105 * math.exp((17.27 * temp_c) / (237.7 + temp_c)) - 4.0, 1)


def _predict_aqi_24h(weights: Dict, pm25: float, pm10: float, wind: float, slope: float, hum: float) -> float:
    m = weights["regressors"]["aqiNext24h"]
    feats = [pm25, pm10, wind, slope, hum]
    pred = m["bias"]
    for j, val in enumerate(feats):
        pred += m["weights"][j] * ((val - m["means"][j]) / m["stds"][j])
    return round(max(10.0, min(500.0, pred)), 1)


def _detect_patterns(
    temp_c: float,
    heat_idx: float,
    hum_pct: float,
    wind: float,
    precip_6h: float,
    rain_7d: float,
    soil: float,
    us_aqi: float,
    pm25_slope: float,
) -> List[str]:
    tags: List[str] = []
    if precip_6h >= 12 and soil >= 0.32:
        tags.append("Heavy Rain + Saturated Soil")
    elif precip_6h >= 4:
        tags.append("Active Rainfall Band")
    if us_aqi >= 180 and wind <= 8:
        tags.append("Stagnant Wind + PM2.5 Trap")
    elif pm25_slope >= 4:
        tags.append("Rising Particulate Trend")
    if temp_c >= 38 or heat_idx >= 41:
        tags.append("High Heat Index Stress")
    if rain_7d <= 2 and soil <= 0.14:
        tags.append("Multi-Day Dry Spell + Low Soil")
    if hum_pct >= 82 and wind <= 7 and temp_c <= 21:
        tags.append("Dense Fog Signature")
    if not tags:
        tags.append("Stable Weather Pattern")
    return tags[:3]


def fetch_india_overview(weights: Dict) -> Dict:
    now = time.time()
    if _india_cache["payload"] and (now - _india_cache["ts"] < CACHE_TTL_SEC):
        return _india_cache["payload"]

    lats = ",".join(f"{pt[3]:.4f}" for pt in INDIA_MONITOR_POINTS)
    lons = ",".join(f"{pt[4]:.4f}" for pt in INDIA_MONITOR_POINTS)

    w_url = (
        f"https://api.open-meteo.com/v1/forecast?latitude={lats}&longitude={lons}"
        "&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,soil_moisture_0_to_7cm"
        "&hourly=temperature_2m,precipitation"
        "&daily=temperature_2m_max,precipitation_sum,uv_index_max,et0_fao_evapotranspiration"
        "&forecast_days=7&timezone=Asia%2FKolkata"
    )
    a_url = (
        f"https://air-quality-api.open-meteo.com/v1/air-quality?latitude={lats}&longitude={lons}"
        "&current=pm2_5,pm10,us_aqi&hourly=pm2_5&forecast_days=2&timezone=Asia%2FKolkata"
    )

    w_list: List[Dict] = []
    a_list: List[Dict] = []
    try:
        wr = requests.get(w_url, timeout=10)
        if wr.status_code == 200:
            raw = wr.json()
            w_list = raw if isinstance(raw, list) else [raw]
    except Exception:
        pass

    try:
        ar = requests.get(a_url, timeout=10)
        if ar.status_code == 200:
            raw = ar.json()
            a_list = raw if isinstance(raw, list) else [raw]
    except Exception:
        pass

    sachet = fetch_sachet_alerts()
    regions: List[Dict] = []

    for idx, (code, name, zone, lat, lon) in enumerate(INDIA_MONITOR_POINTS):
        wi = w_list[idx] if idx < len(w_list) else {}
        ai = a_list[idx] if idx < len(a_list) else {}
        cur = wi.get("current", {})
        hr = wi.get("hourly", {})
        dy = wi.get("daily", {})
        ac = ai.get("current", {})
        ah = ai.get("hourly", {})

        temp_c = float(cur.get("temperature_2m", 26.0) or 26.0)
        hum_pct = float(cur.get("relative_humidity_2m", 50.0) or 50.0)
        precip = float(cur.get("precipitation", 0.0) or 0.0)
        wind = float(cur.get("wind_speed_10m", 8.0) or 8.0)
        soil = float(cur.get("soil_moisture_0_to_7cm", 0.2) or 0.2)
        pm25 = float(ac.get("pm2_5", 25.0) or 25.0)
        pm10 = float(ac.get("pm10", 48.0) or 48.0)
        us_aqi = float(ac.get("us_aqi", 60.0) or 60.0)

        hr_p = (hr.get("precipitation") or [])[:6]
        precip_6h = sum(float(v or 0.0) for v in hr_p)
        hr_t = (hr.get("temperature_2m") or [])[:6]
        temp_trend = float(hr_t[-1] - hr_t[0]) if len(hr_t) >= 2 and hr_t[0] is not None and hr_t[-1] is not None else 0.0
        hr_pm = (ah.get("pm2_5") or [])[:6]
        pm25_slope = float((hr_pm[-1] - hr_pm[0]) / max(1, len(hr_pm) - 1)) if len(hr_pm) >= 2 and hr_pm[0] is not None and hr_pm[-1] is not None else 0.0
        uv_max = float((dy.get("uv_index_max") or [6.0])[0] or 6.0)
        temp_max = float((dy.get("temperature_2m_max") or [temp_c])[0] or temp_c)
        rain_7d = sum(float(v or 0.0) for v in (dy.get("precipitation_sum") or [])[:7])
        et0 = float((dy.get("et0_fao_evapotranspiration") or [4.0])[0] or 4.0)

        p_flood, _ = predict_logistic(weights["classifiers"]["FLOOD"], [precip, precip_6h, soil, hum_pct, 1.0, 0.0], FEATURE_NAMES["FLOOD"])
        p_heat, _ = predict_logistic(weights["classifiers"]["HEAT"], [temp_c, hum_pct, uv_max, wind, temp_trend, 0.0], FEATURE_NAMES["HEAT"])
        p_aqi, _ = predict_logistic(weights["classifiers"]["AQI"], [pm25, pm10, wind, hum_pct, pm25_slope, 0.0], FEATURE_NAMES["AQI"])
        p_water, _ = predict_logistic(weights["classifiers"]["WATER"], [rain_7d, soil, temp_max, et0, hum_pct, 0.0], FEATURE_NAMES["WATER"])
        pred_aqi24 = _predict_aqi_24h(weights, pm25, pm10, wind, pm25_slope, hum_pct)

        probs = {"FLOOD": p_flood, "HEAT": p_heat, "AQI": p_aqi, "WATER": p_water}
        dominant = max(probs, key=probs.get)
        max_p = probs[dominant]
        heat_idx = _heat_index(temp_c, hum_pct)

        regions.append({
            "code": code,
            "name": name,
            "zone": zone,
            "lat": lat,
            "lon": lon,
            "tempC": round(temp_c, 1),
            "heatIndexC": heat_idx,
            "humidityPct": round(hum_pct),
            "windKmh": round(wind, 1),
            "precip6hMm": round(precip_6h, 1),
            "rain7dMm": round(rain_7d, 1),
            "soilMoisture": round(soil, 3),
            "usAqi": round(us_aqi),
            "predictedAqi24h": pred_aqi24,
            "probabilities": {k: round(v, 4) for k, v in probs.items()},
            "dominantHazard": dominant,
            "maxProbability": round(max_p, 4),
            "riskLevel": _risk_level(max_p),
            "patterns": _detect_patterns(temp_c, heat_idx, hum_pct, wind, precip_6h, rain_7d, soil, us_aqi, pm25_slope),
        })

    regions.sort(key=lambda r: r["maxProbability"], reverse=True)
    critical_count = sum(1 for r in regions if r["riskLevel"] == "CRITICAL")
    elevated_count = sum(1 for r in regions if r["riskLevel"] == "ELEVATED")
    top = regions[0] if regions else None

    payload = {
        "ok": len(w_list) > 0,
        "fetchedAt": int(now * 1000),
        "summary": {
            "monitoredRegions": len(regions),
            "criticalCount": critical_count,
            "elevatedCount": elevated_count,
            "lowCount": len(regions) - critical_count - elevated_count,
            "sachetAlertCount": sachet["count"],
            "highestRiskRegion": top["name"] if top else None,
            "highestHazard": top["dominantHazard"] if top else None,
            "highestProbability": top["maxProbability"] if top else 0,
        },
        "regions": regions,
        "sachetAlerts": sachet["alerts"],
    }
    if w_list:
        _india_cache["ts"] = now
        _india_cache["payload"] = payload
    return payload
