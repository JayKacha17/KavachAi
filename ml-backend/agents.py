"""
KavachAI Multi-Agent Orchestrator (Python)
------------------------------------------
No hardcoded cities or pre-defined disasters.
Runs live against ANY latitude/longitude:
  1. Collector Agent: Open-Meteo Forecast + Air Quality + River Discharge + 5-sector spatial sweep
  2. ML Predictor Agent: Trained Logistic Classifiers + Next-24h AQI Regressor
  3. Transfer-Region Planner Agent: Automatically selects neighboring sectors crossing risk thresholds
  4. Alert Synthesizer Agent: Generates concise, calm wire payload (unsigned until human approves)
"""

from __future__ import annotations

import math
import time
from typing import Dict, List, Optional

import requests

from ml_models import FEATURE_NAMES, predict_logistic

SECTOR_OFFSETS = [
    ("CENTER", "Center Sector", 0.0, 0.0),
    ("NORTH", "North Sector (+12 km)", 0.11, 0.0),
    ("SOUTH", "South Sector (-12 km)", -0.11, 0.0),
    ("EAST", "East Sector (+12 km)", 0.0, 0.12),
    ("WEST", "West Sector (-12 km)", 0.0, -0.12),
]


def _safe_get_json(url: str, timeout: int = 8) -> Optional[Dict]:
    try:
        res = requests.get(url, timeout=timeout)
        if res.status_code == 200:
            return res.json()
    except Exception:
        return None
    return None


def _predict_aqi_24h(weights: Dict, pm25: float, pm10: float, wind: float, slope: float, hum: float) -> float:
    m = weights["regressors"]["aqiNext24h"]
    feats = [pm25, pm10, wind, slope, hum]
    pred = m["bias"]
    for j, val in enumerate(feats):
        pred += m["weights"][j] * ((val - m["means"][j]) / m["stds"][j])
    return round(max(10.0, min(500.0, pred)), 1)


def _risk_level(prob: float) -> str:
    if prob >= 0.72:
        return "CRITICAL"
    if prob >= 0.45:
        return "ELEVATED"
    return "LOW"


def _compute_heat_index(temp_c: float, hum_pct: float) -> float:
    return round(temp_c + 0.33 * (hum_pct / 100.0) * 6.105 * math.exp((17.27 * temp_c) / (237.7 + temp_c)) - 4.0, 1)


def run_multi_agent_pipeline(
    lat: float,
    lon: float,
    place_label: str,
    weights: Dict,
    reports: Optional[List[Dict]] = None,
    sensor_override: Optional[Dict] = None,
) -> Dict:
    t0 = time.perf_counter()
    reports = reports or []

    # ---- Agent 1: Collector Agent (Live Open-Source APIs + 5-sector sweep) ----
    lats = ",".join(f"{lat + dlat:.4f}" for _, _, dlat, _ in SECTOR_OFFSETS)
    lons = ",".join(f"{lon + dlon:.4f}" for _, _, _, dlon in SECTOR_OFFSETS)

    w_url = (
        f"https://api.open-meteo.com/v1/forecast?latitude={lats}&longitude={lons}"
        "&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,soil_moisture_0_to_7cm"
        "&hourly=temperature_2m,precipitation,precipitation_probability,relative_humidity_2m,uv_index,wind_speed_10m"
        "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,uv_index_max,wind_speed_10m_max,et0_fao_evapotranspiration"
        "&forecast_days=7&timezone=auto"
    )
    a_url = (
        f"https://air-quality-api.open-meteo.com/v1/air-quality?latitude={lats}&longitude={lons}"
        "&current=pm2_5,pm10,us_aqi,ozone&hourly=pm2_5,us_aqi&forecast_days=2&timezone=auto"
    )
    f_url = (
        f"https://flood-api.open-meteo.com/v1/flood?latitude={lat:.4f}&longitude={lon:.4f}"
        "&daily=river_discharge,river_discharge_mean&forecast_days=5"
    )

    w_raw = _safe_get_json(w_url)
    a_raw = _safe_get_json(a_url)
    f_raw = _safe_get_json(f_url)

    w_list = w_raw if isinstance(w_raw, list) else ([w_raw] if w_raw else [])
    a_list = a_raw if isinstance(a_raw, list) else ([a_raw] if a_raw else [])

    if not w_list:
        raise RuntimeError("Could not reach Open-Meteo APIs from Python ML backend.")

    # River discharge ratio
    discharge_ratio = 1.0
    discharge_val = None
    if f_raw and f_raw.get("daily", {}).get("river_discharge"):
        vals = [v for v in f_raw["daily"]["river_discharge"] if isinstance(v, (int, float))]
        means = [v for v in f_raw["daily"].get("river_discharge_mean", []) if isinstance(v, (int, float))]
        if vals:
            discharge_val = round(vals[0], 2)
            base = means[0] if means and means[0] > 0.1 else max(1.0, sum(vals) / len(vals))
            discharge_ratio = max(0.3, min(3.5, vals[0] / base))

    # Count distinct anonymous citizen reports per hazard
    report_counts = {"FLOOD": 0, "HEAT": 0, "AQI": 0, "WATER": 0}
    seen_alias = set()
    for r in reports:
        cat = str(r.get("cat", "")).upper()
        alias = str(r.get("alias", ""))
        if cat in report_counts and (cat, alias) not in seen_alias:
            seen_alias.add((cat, alias))
            report_counts[cat] += 1

    # ---- Agent 2 & 3: ML Predictor + Transfer-Region Selector across 5 sectors ----
    sectors = []
    center_predictions = None
    center_hourly = []
    center_daily = []
    center_current = {}

    for idx, (code, label, dlat, dlon) in enumerate(SECTOR_OFFSETS):
        w_item = w_list[idx] if idx < len(w_list) else w_list[0]
        a_item = a_list[idx] if idx < len(a_list) else (a_list[0] if a_list else {})
        cur = w_item.get("current", {})
        daily = w_item.get("daily", {})
        hourly = w_item.get("hourly", {})
        aq_cur = (a_item or {}).get("current", {})
        aq_hr = (a_item or {}).get("hourly", {})

        temp_c = float((sensor_override or {}).get("tempC", cur.get("temperature_2m", 25.0)) or 25.0)
        hum_pct = float((sensor_override or {}).get("hum", cur.get("relative_humidity_2m", 50.0)) or 50.0)
        precip = float(cur.get("precipitation", 0.0) or 0.0)
        wind = float(cur.get("wind_speed_10m", 10.0) or 10.0)
        soil = float(cur.get("soil_moisture_0_to_7cm", 0.22) or 0.22)
        pm25 = float(aq_cur.get("pm2_5", 20.0) or 20.0)
        pm10 = float(aq_cur.get("pm10", 40.0) or 40.0)
        us_aqi = float(aq_cur.get("us_aqi", 55.0) or 55.0)

        hr_precip = hourly.get("precipitation", [])[:6]
        precip_6h = sum(float(v or 0.0) for v in hr_precip)
        hr_temp = hourly.get("temperature_2m", [])[:6]
        temp_trend = float(hr_temp[-1] - hr_temp[0]) if len(hr_temp) >= 2 and hr_temp[0] is not None and hr_temp[-1] is not None else 0.0
        hr_pm = aq_hr.get("pm2_5", [])[:6]
        pm25_slope = float((hr_pm[-1] - hr_pm[0]) / max(1, len(hr_pm) - 1)) if len(hr_pm) >= 2 and hr_pm[0] is not None and hr_pm[-1] is not None else 0.0
        uv_max = float((daily.get("uv_index_max") or [5.0])[0] or 5.0)
        temp_max = float((daily.get("temperature_2m_max") or [temp_c])[0] or temp_c)
        rain_7d = sum(float(v or 0.0) for v in (daily.get("precipitation_sum") or [])[:7])
        et0 = float((daily.get("et0_fao_evapotranspiration") or [4.0])[0] or 4.0)

        # ML inferences
        p_flood, c_flood = predict_logistic(
            weights["classifiers"]["FLOOD"],
            [precip, precip_6h, soil, hum_pct, discharge_ratio, float(report_counts["FLOOD"] if idx == 0 else 0)],
            FEATURE_NAMES["FLOOD"],
        )
        p_heat, c_heat = predict_logistic(
            weights["classifiers"]["HEAT"],
            [temp_c, hum_pct, uv_max, wind, temp_trend, float(report_counts["HEAT"] if idx == 0 else 0)],
            FEATURE_NAMES["HEAT"],
        )
        p_aqi, c_aqi = predict_logistic(
            weights["classifiers"]["AQI"],
            [pm25, pm10, wind, hum_pct, pm25_slope, float(report_counts["AQI"] if idx == 0 else 0)],
            FEATURE_NAMES["AQI"],
        )
        p_water, c_water = predict_logistic(
            weights["classifiers"]["WATER"],
            [rain_7d, soil, temp_max, et0, hum_pct, float(report_counts["WATER"] if idx == 0 else 0)],
            FEATURE_NAMES["WATER"],
        )
        pred_aqi_24 = _predict_aqi_24h(weights, pm25, pm10, wind, pm25_slope, hum_pct)

        probs = {"FLOOD": p_flood, "HEAT": p_heat, "AQI": p_aqi, "WATER": p_water}
        dominant = max(probs, key=probs.get)
        max_prob = probs[dominant]
        transfer_recommended = max_prob >= 0.45

        sector_obj = {
            "id": code,
            "label": place_label if code == "CENTER" else label,
            "lat": round(lat + dlat, 4),
            "lon": round(lon + dlon, 4),
            "dominantHazard": dominant,
            "maxProbability": round(max_prob, 4),
            "riskLevel": _risk_level(max_prob),
            "transferRecommended": transfer_recommended,
            "probabilities": {k: round(v, 4) for k, v in probs.items()},
            "tempC": round(temp_c, 1),
            "heatIndexC": _compute_heat_index(temp_c, hum_pct),
            "precipMmHr": round(precip, 1),
            "usAqi": round(us_aqi),
            "predictedAqi24h": pred_aqi_24,
            "soilMoisture": round(soil, 3),
        }
        sectors.append(sector_obj)

        if idx == 0:
            center_current = {
                "tempC": round(temp_c, 1),
                "humidityPct": round(hum_pct),
                "precipMmHr": round(precip, 1),
                "precip6hMm": round(precip_6h, 1),
                "windKmh": round(wind, 1),
                "soilMoisture": round(soil, 3),
                "usAqi": round(us_aqi),
                "pm25": round(pm25, 1),
                "pm10": round(pm10, 1),
                "pm25Slope": round(pm25_slope, 2),
                "predictedAqi24h": pred_aqi_24,
                "heatIndexC": _compute_heat_index(temp_c, hum_pct),
                "riverDischarge": discharge_val,
                "dischargeRatio": round(discharge_ratio, 2),
                "rain7dMm": round(rain_7d, 1),
                "et0Mm": round(et0, 2),
            }
            center_predictions = {
                "FLOOD": {"probability": round(p_flood, 4), "level": _risk_level(p_flood), "drivers": c_flood[:4]},
                "HEAT": {"probability": round(p_heat, 4), "level": _risk_level(p_heat), "drivers": c_heat[:4]},
                "AQI": {"probability": round(p_aqi, 4), "level": _risk_level(p_aqi), "drivers": c_aqi[:4]},
                "WATER": {"probability": round(p_water, 4), "level": _risk_level(p_water), "drivers": c_water[:4]},
            }
            times = hourly.get("time", [])[:24]
            for hi, ts in enumerate(times):
                center_hourly.append({
                    "time": ts,
                    "tempC": hourly.get("temperature_2m", [None] * 24)[hi],
                    "precipProb": hourly.get("precipitation_probability", [0] * 24)[hi],
                    "precipMm": hourly.get("precipitation", [0] * 24)[hi],
                    "usAqi": (aq_hr.get("us_aqi", [None] * 24) + [None] * 24)[hi],
                })
            dt = daily.get("time", [])[:7]
            for di, dstr in enumerate(dt):
                center_daily.append({
                    "date": dstr,
                    "weatherCode": (daily.get("weather_code") or [0] * 7)[di],
                    "tempMaxC": (daily.get("temperature_2m_max") or [0] * 7)[di],
                    "tempMinC": (daily.get("temperature_2m_min") or [0] * 7)[di],
                    "precipProbPct": (daily.get("precipitation_probability_max") or [0] * 7)[di],
                    "precipSumMm": (daily.get("precipitation_sum") or [0] * 7)[di],
                    "uvMax": (daily.get("uv_index_max") or [0] * 7)[di],
                    "windMaxKmh": (daily.get("wind_speed_10m_max") or [0] * 7)[di],
                    "et0Mm": (daily.get("et0_fao_evapotranspiration") or [0] * 7)[di],
                })

    # ---- Agent 4: Alert Synthesizer & Transfer Recommendation ----
    center = sectors[0]
    target_sectors = [s for s in sectors if s["transferRecommended"]]
    top_hazard = center["dominantHazard"]
    top_prob = center["maxProbability"]
    ttl = 5 if top_prob >= 0.72 else 3 if top_prob >= 0.45 else 2
    elapsed_ms = max(1, round((time.perf_counter() - t0) * 1000))

    wire_msg = (
        f"{place_label}: {top_hazard} {int(round(top_prob * 100))}% ({center['riskLevel']}). "
        f"T={center_current['tempC']}C AQI={center_current['usAqi']}→{round(center_current['predictedAqi24h'])}. "
        f"Sectors:{','.join(s['id'] for s in (target_sectors or [center]))}"
    )[:155]

    return {
        "engine": "PYTHON_ML_SERVER",
        "fetchedAt": int(time.time() * 1000),
        "elapsedMs": elapsed_ms,
        "location": {"lat": lat, "lon": lon, "label": place_label},
        "current": center_current,
        "predictions": center_predictions,
        "sectors": sectors,
        "recommendedTransferRegions": [s["id"] for s in target_sectors],
        "hourly": center_hourly,
        "daily": center_daily,
        "draftAlert": {
            "hazard": top_hazard,
            "probability": round(top_prob, 4),
            "riskLevel": center["riskLevel"],
            "recommendedTtl": ttl,
            "wireMessage": wire_msg,
            "confidencePct": int(round(max(25, min(96, top_prob * 100)))),
        },
        "trace": [
            {
                "agent": "COLLECTOR",
                "title": "1. Collector Agent",
                "summary": f"Swept 5 dynamic sectors around {place_label} via Open-Meteo Forecast, Air Quality & River Flood APIs.",
                "details": [
                    f"Rain 6h: {center_current['precip6hMm']} mm · Soil moisture: {center_current['soilMoisture']}",
                    f"PM2.5: {center_current['pm25']} µg/m³ · Discharge ratio: {center_current['dischargeRatio']}×",
                    f"Citizen report clusters ingested: {sum(report_counts.values())}",
                ],
            },
            {
                "agent": "ML_PREDICTOR",
                "title": "2. ML Predictor Agent (Python Trained Weights)",
                "summary": f"Ran 4 Logistic Regression hazard classifiers + AQI 24h Ridge Regressor.",
                "details": [
                    f"Flood {round(center_predictions['FLOOD']['probability']*100)}% · Heat {round(center_predictions['HEAT']['probability']*100)}% · AQI {round(center_predictions['AQI']['probability']*100)}% · Water {round(center_predictions['WATER']['probability']*100)}%",
                    f"Next-24h predicted AQI peak: {center_current['predictedAqi24h']}",
                ],
            },
            {
                "agent": "REGION_ROUTER",
                "title": "3. Transfer-Region Planner Agent",
                "summary": f"Flagged {len(target_sectors)} of 5 surrounding sectors for alert transfer.",
                "details": [
                    "Targets: " + (", ".join(f"{s['id']} ({round(s['maxProbability']*100)}%)" for s in target_sectors) or "None above 45% threshold (routine watch only)"),
                    f"Recommended mesh TTL: {ttl}",
                ],
            },
            {
                "agent": "SYNTHESIZER",
                "title": "4. Alert Synthesizer Agent (Human Gate Enforced)",
                "summary": "Prepared unsigned compact wire draft awaiting human approval & Ed25519 signature.",
                "details": [
                    f"Draft size: {len(wire_msg.encode('utf-8'))} bytes text",
                    "Status: PENDING — autonomous mass broadcast blocked.",
                ],
            },
        ],
        "modelMetrics": {
            "classifiers": {k: v["metrics"] for k, v in weights["classifiers"].items()},
            "aqiNext24h": weights["regressors"]["aqiNext24h"]["metrics"],
        },
    }
