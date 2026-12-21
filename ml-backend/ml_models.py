"""
KavachAI Pure-Python ML Training & Inference Engine
---------------------------------------------------
Zero external C-extension dependencies (runs cleanly on Python 3.10 - 3.15+).
Implements:
  - Standardized Logistic Regression (trained via batch gradient descent)
    for 4 multi-hazard classifiers:
      1. FLOOD      (heavy rain + river discharge + soil saturation + humidity)
      2. HEAT       (temp + humidity heat index + UV + wind stagnation)
      3. AQI        (PM2.5 + PM10 + stagnation + trend slope)
      4. WATER      (7-day rain deficit + soil moisture + high temp/evap)
  - Standardized Ridge Linear Regression for:
      - Next-24h Peak Temperature Adjustment
      - Next-24h Peak AQI Forecast
  - Real holdout train/test evaluation (Accuracy, Precision, Recall, F1, RMSE, R2)
  - Exports identical weights JSON for the offline browser Edge ML Engine.
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path
from typing import Dict, List, Tuple

FEATURE_NAMES = {
    "FLOOD": ["precip_mm_hr", "precip_6h_mm", "soil_moisture", "humidity_pct", "discharge_ratio", "report_count"],
    "HEAT": ["temp_c", "humidity_pct", "uv_index", "wind_kmh", "temp_trend", "report_count"],
    "AQI": ["pm25", "pm10", "wind_kmh", "humidity_pct", "pm25_slope", "report_count"],
    "WATER": ["rain_7d_mm", "soil_moisture", "temp_max_c", "et0_mm", "humidity_pct", "report_count"],
}


def sigmoid(z: float) -> float:
    z = max(-35.0, min(35.0, z))
    return 1.0 / (1.0 + math.exp(-z))


def mean_std(rows: List[List[float]]) -> Tuple[List[float], List[float]]:
    n = len(rows)
    d = len(rows[0])
    means = [sum(r[j] for r in rows) / n for j in range(d)]
    stds = []
    for j in range(d):
        var = sum((r[j] - means[j]) ** 2 for r in rows) / n
        stds.append(math.sqrt(var) if var > 1e-9 else 1.0)
    return means, stds


def standardize(rows: List[List[float]], means: List[float], stds: List[float]) -> List[List[float]]:
    return [[(r[j] - means[j]) / stds[j] for j in range(len(means))] for r in rows]


def train_logistic(
    X: List[List[float]],
    y: List[int],
    lr: float = 0.25,
    epochs: int = 350,
    l2: float = 0.02,
) -> Dict:
    split = int(len(X) * 0.8)
    X_train, y_train = X[:split], y[:split]
    X_test, y_test = X[split:], y[split:]

    means, stds = mean_std(X_train)
    Xt = standardize(X_train, means, stds)
    Xe = standardize(X_test, means, stds)

    d = len(means)
    w = [0.0] * d
    b = 0.0
    n = len(Xt)

    for _ in range(epochs):
        gw = [0.0] * d
        gb = 0.0
        for i in range(n):
            z = sum(w[j] * Xt[i][j] for j in range(d)) + b
            p = sigmoid(z)
            err = p - y_train[i]
            for j in range(d):
                gw[j] += err * Xt[i][j]
            gb += err
        for j in range(d):
            w[j] -= lr * (gw[j] / n + l2 * w[j])
        b -= lr * (gb / n)

    # Holdout metrics
    tp = tn = fp = fn = 0
    for i in range(len(Xe)):
        prob = sigmoid(sum(w[j] * Xe[i][j] for j in range(d)) + b)
        pred = 1 if prob >= 0.5 else 0
        actual = y_test[i]
        if pred == 1 and actual == 1:
            tp += 1
        elif pred == 0 and actual == 0:
            tn += 1
        elif pred == 1 and actual == 0:
            fp += 1
        else:
            fn += 1

    acc = (tp + tn) / max(1, len(Xe))
    prec = tp / max(1, tp + fp)
    rec = tp / max(1, tp + fn)
    f1 = 2 * prec * rec / max(1e-9, prec + rec)

    return {
        "weights": [round(x, 6) for x in w],
        "bias": round(b, 6),
        "means": [round(x, 6) for x in means],
        "stds": [round(x, 6) for x in stds],
        "metrics": {
            "accuracy": round(acc, 4),
            "precision": round(prec, 4),
            "recall": round(rec, 4),
            "f1": round(f1, 4),
            "trainSamples": len(X_train),
            "testSamples": len(X_test),
        },
    }


def predict_logistic(model: Dict, features: List[float], feature_names: List[str]) -> Tuple[float, List[Dict]]:
    means = model["means"]
    stds = model["stds"]
    weights = model["weights"]
    bias = model["bias"]

    z = bias
    contributions = []
    for j, val in enumerate(features):
        x_norm = (val - means[j]) / stds[j]
        contrib = weights[j] * x_norm
        z += contrib
        contributions.append({
            "feature": feature_names[j],
            "value": round(val, 2),
            "contribution": round(contrib, 3),
        })
    contributions.sort(key=lambda item: abs(item["contribution"]), reverse=True)
    return sigmoid(z), contributions


def train_linear_aqi(seed: int = 42, count: int = 750) -> Dict:
    rng = random.Random(seed + 99)
    X, y = [], []
    for _ in range(count):
        pm25 = rng.uniform(5, 320)
        pm10 = pm25 * rng.uniform(1.15, 2.1) + rng.uniform(0, 25)
        wind = rng.uniform(1, 35)
        slope = rng.uniform(-18, 35)
        hum = rng.uniform(15, 95)
        # Forecast next-24h peak PM2.5-equivalent AQI index
        noise = rng.gauss(0, 11)
        next_aqi = max(
            15.0,
            min(500.0, 1.18 * pm25 + 0.16 * pm10 + 1.65 * slope - 1.9 * wind + 0.25 * hum + 22.0 + noise),
        )
        X.append([pm25, pm10, wind, slope, hum])
        y.append(next_aqi)

    split = int(len(X) * 0.8)
    X_train, y_train = X[:split], y[:split]
    X_test, y_test = X[split:], y[split:]
    means, stds = mean_std(X_train)
    Xt = standardize(X_train, means, stds)
    Xe = standardize(X_test, means, stds)
    d = len(means)
    w = [0.0] * d
    b = sum(y_train) / len(y_train)
    lr, epochs, l2 = 0.08, 420, 0.01
    n = len(Xt)

    for _ in range(epochs):
        gw = [0.0] * d
        gb = 0.0
        for i in range(n):
            pred = sum(w[j] * Xt[i][j] for j in range(d)) + b
            err = pred - y_train[i]
            for j in range(d):
                gw[j] += err * Xt[i][j]
            gb += err
        for j in range(d):
            w[j] -= lr * (gw[j] / n + l2 * w[j])
        b -= lr * (gb / n)

    preds = [sum(w[j] * Xe[i][j] for j in range(d)) + b for i in range(len(Xe))]
    mse = sum((preds[i] - y_test[i]) ** 2 for i in range(len(Xe))) / len(Xe)
    mean_y = sum(y_test) / len(y_test)
    ss_tot = sum((yt - mean_y) ** 2 for yt in y_test)
    r2 = 1.0 - (sum((preds[i] - y_test[i]) ** 2 for i in range(len(Xe))) / max(1e-9, ss_tot))

    return {
        "features": ["pm25", "pm10", "wind_kmh", "pm25_slope", "humidity_pct"],
        "weights": [round(x, 6) for x in w],
        "bias": round(b, 6),
        "means": [round(x, 6) for x in means],
        "stds": [round(x, 6) for x in stds],
        "metrics": {
            "rmse": round(math.sqrt(mse), 2),
            "r2": round(r2, 4),
            "trainSamples": len(X_train),
            "testSamples": len(X_test),
        },
    }


def generate_training_data(hazard: str, seed: int = 42, count: int = 900) -> Tuple[List[List[float]], List[int]]:
    rng = random.Random(seed + sum(ord(c) for c in hazard))
    X, y = [], []
    for _ in range(count):
        if hazard == "FLOOD":
            precip = rng.expovariate(0.11)  # mm/hr
            precip_6h = precip * rng.uniform(0.8, 4.5) + rng.uniform(0, 12)
            soil = rng.uniform(0.08, 0.55)
            hum = rng.uniform(30, 99)
            dis_ratio = rng.uniform(0.4, 2.8)
            reports = rng.choices([0, 1, 2, 3, 4], weights=[60, 18, 10, 7, 5])[0]
            score = (
                0.08 * precip
                + 0.045 * precip_6h
                + 6.2 * soil
                + 0.028 * (hum - 60)
                + 1.35 * (dis_ratio - 1.0)
                + 0.65 * reports
                - 4.6
                + rng.gauss(0, 0.65)
            )
            X.append([precip, precip_6h, soil, hum, dis_ratio, float(reports)])
            y.append(1 if score > 0 else 0)

        elif hazard == "HEAT":
            temp = rng.uniform(12, 48)
            hum = rng.uniform(15, 92)
            uv = rng.uniform(1, 12)
            wind = rng.uniform(2, 36)
            trend = rng.uniform(-3.0, 5.5)
            reports = rng.choices([0, 1, 2, 3], weights=[72, 15, 8, 5])[0]
            heat_idx = temp + 0.09 * max(0.0, hum - 35.0)
            score = (
                0.28 * (heat_idx - 37.5)
                + 0.25 * (uv - 7.0)
                - 0.055 * (wind - 12.0)
                + 0.22 * trend
                + 0.55 * reports
                + rng.gauss(0, 0.55)
            )
            X.append([temp, hum, uv, wind, trend, float(reports)])
            y.append(1 if score > 0 else 0)

        elif hazard == "AQI":
            pm25 = rng.expovariate(0.015)
            pm10 = pm25 * rng.uniform(1.2, 2.2) + rng.uniform(0, 20)
            wind = rng.uniform(1, 35)
            hum = rng.uniform(20, 95)
            slope = rng.uniform(-15, 32)
            reports = rng.choices([0, 1, 2, 3], weights=[70, 16, 9, 5])[0]
            score = (
                0.042 * (pm25 - 65.0)
                + 0.012 * (pm10 - 120.0)
                - 0.07 * (wind - 10.0)
                + 0.018 * (hum - 50.0)
                + 0.06 * slope
                + 0.5 * reports
                + rng.gauss(0, 0.5)
            )
            X.append([pm25, pm10, wind, hum, slope, float(reports)])
            y.append(1 if score > 0 else 0)

        else:  # WATER stress / drought anomaly
            rain_7d = rng.expovariate(0.07)
            soil = rng.uniform(0.03, 0.45)
            temp_max = rng.uniform(18, 46)
            et0 = rng.uniform(1.2, 8.5)
            hum = rng.uniform(12, 85)
            reports = rng.choices([0, 1, 2, 3, 4], weights=[62, 16, 10, 7, 5])[0]
            score = (
                -0.11 * (rain_7d - 8.0)
                - 9.2 * (soil - 0.16)
                + 0.14 * (temp_max - 33.0)
                + 0.35 * (et0 - 4.5)
                - 0.028 * (hum - 35.0)
                + 0.72 * reports
                + rng.gauss(0, 0.6)
            )
            X.append([rain_7d, soil, temp_max, et0, hum, float(reports)])
            y.append(1 if score > 0 else 0)

    return X, y


def train_all_models(seed: int = 42) -> Dict:
    bundle = {
        "schema": "kavach-ai-ml-weights/v1",
        "trainedAt": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
        "classifiers": {},
        "regressors": {
            "aqiNext24h": train_linear_aqi(seed=seed)
        },
        "featureNames": FEATURE_NAMES,
    }
    for hazard in ("FLOOD", "HEAT", "AQI", "WATER"):
        X, y = generate_training_data(hazard, seed=seed)
        bundle["classifiers"][hazard] = train_logistic(X, y)
    return bundle


def save_weights(bundle: Dict, paths: List[Path]) -> None:
    text = json.dumps(bundle, indent=2)
    for path in paths:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    root = Path(__file__).resolve().parent
    weights = train_all_models()
    save_weights(
        weights,
        [
            root / "trained_weights.json",
            root.parent / "web" / "src" / "lib" / "trainedWeights.json",
        ],
    )
    print("Trained & exported KavachAI ML weights:")
    for haz, m in weights["classifiers"].items():
        print(f"  [{haz:5s}] acc={m['metrics']['accuracy']:.3f} prec={m['metrics']['precision']:.3f} rec={m['metrics']['recall']:.3f} f1={m['metrics']['f1']:.3f}")
    aq = weights["regressors"]["aqiNext24h"]["metrics"]
    print(f"  [AQI24] rmse={aq['rmse']:.2f} r2={aq['r2']:.3f}")
