import weightsJson from './trainedWeights.json';
import type {
  AnalysisResult,
  CitizenReport,
  FeatureContribution,
  GeoLocation,
  HazardKey,
  HazardPrediction,
  RiskLevel,
  SectorAssessment
} from '../types';

export const PYTHON_ML_API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

interface LogisticModel {
  weights: number[];
  bias: number;
  means: number[];
  stds: number[];
  metrics: {
    accuracy: number;
    precision: number;
    recall: number;
    f1: number;
    trainSamples: number;
    testSamples: number;
  };
}

interface WeightsBundle {
  schema: string;
  trainedAt: string;
  classifiers: Record<HazardKey, LogisticModel>;
  regressors: {
    aqiNext24h: {
      weights: number[];
      bias: number;
      means: number[];
      stds: number[];
      metrics: { rmse: number; r2: number; trainSamples: number; testSamples: number };
    };
  };
  featureNames: Record<HazardKey, string[]>;
}

const WEIGHTS = weightsJson as unknown as WeightsBundle;

const SECTOR_OFFSETS: Array<[string, string, number, number]> = [
  ['CENTER', 'Center Sector', 0, 0],
  ['NORTH', 'North (+12 km)', 0.11, 0],
  ['SOUTH', 'South (-12 km)', -0.11, 0],
  ['EAST', 'East (+12 km)', 0, 0.12],
  ['WEST', 'West (-12 km)', 0, -0.12]
];

function sigmoid(z: number): number {
  const clamped = Math.max(-35, Math.min(35, z));
  return 1 / (1 + Math.exp(-clamped));
}

function predictLogistic(
  model: LogisticModel,
  features: number[],
  names: string[]
): { prob: number; drivers: FeatureContribution[] } {
  let z = model.bias;
  const drivers: FeatureContribution[] = features.map((val, j) => {
    const contrib = model.weights[j] * ((val - model.means[j]) / model.stds[j]);
    z += contrib;
    return {
      feature: names[j],
      value: Math.round(val * 100) / 100,
      contribution: Math.round(contrib * 1000) / 1000
    };
  });
  drivers.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
  return { prob: sigmoid(z), drivers: drivers.slice(0, 4) };
}

function predictAqi24(pm25: number, pm10: number, wind: number, slope: number, hum: number): number {
  const m = WEIGHTS.regressors.aqiNext24h;
  const feats = [pm25, pm10, wind, slope, hum];
  let pred = m.bias;
  feats.forEach((v, j) => {
    pred += m.weights[j] * ((v - m.means[j]) / m.stds[j]);
  });
  return Math.round(Math.max(10, Math.min(500, pred)) * 10) / 10;
}

function riskLevel(p: number): RiskLevel {
  if (p >= 0.72) return 'CRITICAL';
  if (p >= 0.45) return 'ELEVATED';
  return 'LOW';
}

function heatIndexC(tempC: number, humPct: number): number {
  return Math.round((tempC + 0.33 * (humPct / 100) * 6.105 * Math.exp((17.27 * tempC) / (237.7 + tempC)) - 4) * 10) / 10;
}

export async function checkPythonMlHealth(): Promise<{ online: boolean; trainedAt?: string }> {
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 1200);
    const res = await fetch(`${PYTHON_ML_API}/health`, { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (!res.ok) return { online: false };
    const data = (await res.json()) as { ok?: boolean; trainedAt?: string };
    return { online: Boolean(data.ok), trainedAt: data.trainedAt };
  } catch {
    return { online: false };
  }
}

export async function triggerPythonRetrain(authToken?: string): Promise<boolean> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const res = await fetch(`${PYTHON_ML_API}/train`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ seed: Math.floor(Math.random() * 900) + 10 })
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Runs the 4-Agent ML Prediction Pipeline on ANY chosen location.
 * Prefers the live Python ML server (`127.0.0.1:8000`); seamlessly falls back
 * to the exact same exported trained weights in-browser (Edge ML).
 */
export async function runLivePredictionPipeline(
  loc: GeoLocation,
  reports: CitizenReport[],
  sensorOverride?: { tempC?: number; hum?: number } | null
): Promise<AnalysisResult> {
  // 1. Try local Python ML Backend first
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 8500);
    const res = await fetch(`${PYTHON_ML_API}/agents/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        lat: loc.lat,
        lon: loc.lon,
        label: loc.label,
        reports: reports.map((r) => ({ cat: r.cat, alias: r.alias })),
        sensorOverride: sensorOverride ?? undefined
      })
    });
    window.clearTimeout(timer);
    if (res.ok) {
      return (await res.json()) as AnalysisResult;
    }
  } catch {
    // Seamless fallback to Browser Edge ML with identical trained weights
  }

  // 2. Browser Edge ML Engine (direct Open-Meteo 5-sector sweep + exported trainedWeights.json)
  const t0 = performance.now();
  const lats = SECTOR_OFFSETS.map(([, , dl]) => (loc.lat + dl).toFixed(4)).join(',');
  const lons = SECTOR_OFFSETS.map(([, , , dn]) => (loc.lon + dn).toFixed(4)).join(',');

  const wUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
    `&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,soil_moisture_0_to_7cm` +
    `&hourly=temperature_2m,precipitation,precipitation_probability,relative_humidity_2m,uv_index,wind_speed_10m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,uv_index_max,wind_speed_10m_max,et0_fao_evapotranspiration` +
    `&forecast_days=7&timezone=auto`;
  const aUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lats}&longitude=${lons}` +
    `&current=pm2_5,pm10,us_aqi,ozone&hourly=pm2_5,us_aqi&forecast_days=2&timezone=auto`;
  const fUrl =
    `https://flood-api.open-meteo.com/v1/flood?latitude=${loc.lat.toFixed(4)}&longitude=${loc.lon.toFixed(4)}` +
    `&daily=river_discharge,river_discharge_mean&forecast_days=5`;

  const [wRes, aRes, fRes] = await Promise.all([
    fetch(wUrl),
    fetch(aUrl).catch(() => null),
    fetch(fUrl).catch(() => null)
  ]);
  if (!wRes.ok) throw new Error(`Open-Meteo returned HTTP ${wRes.status}`);

  const wJson = await wRes.json();
  const aJson = aRes && aRes.ok ? await aRes.json() : null;
  const fJson = fRes && fRes.ok ? await fRes.json() : null;

  const wList = Array.isArray(wJson) ? wJson : [wJson];
  const aList = aJson ? (Array.isArray(aJson) ? aJson : [aJson]) : [];

  let dischargeRatio = 1.0;
  let riverDischarge: number | null = null;
  const rVals: number[] = (fJson?.daily?.river_discharge ?? []).filter((v: unknown) => typeof v === 'number');
  const rMeans: number[] = (fJson?.daily?.river_discharge_mean ?? []).filter((v: unknown) => typeof v === 'number');
  if (rVals.length > 0) {
    riverDischarge = Math.round(rVals[0] * 100) / 100;
    const base = rMeans[0] && rMeans[0] > 0.1 ? rMeans[0] : Math.max(1, rVals.reduce((a, b) => a + b, 0) / rVals.length);
    dischargeRatio = Math.max(0.3, Math.min(3.5, rVals[0] / base));
  }

  const counts: Record<HazardKey, number> = { FLOOD: 0, HEAT: 0, AQI: 0, WATER: 0 };
  const seen = new Set<string>();
  reports.forEach((r) => {
    if (r.cat !== 'SOS' && !seen.has(`${r.cat}:${r.alias}`)) {
      seen.add(`${r.cat}:${r.alias}`);
      counts[r.cat] += 1;
    }
  });

  const sectors: SectorAssessment[] = [];
  let centerPreds: Record<HazardKey, HazardPrediction> | null = null;
  let centerCurrent: AnalysisResult['current'] | null = null;
  let hourly: AnalysisResult['hourly'] = [];
  let daily: AnalysisResult['daily'] = [];

  SECTOR_OFFSETS.forEach(([id, label, dlat, dlon], idx) => {
    const wi = wList[idx] ?? wList[0];
    const ai = aList[idx] ?? aList[0] ?? {};
    const cur = wi?.current ?? {};
    const dy = wi?.daily ?? {};
    const hr = wi?.hourly ?? {};
    const ac = ai?.current ?? {};
    const ah = ai?.hourly ?? {};

    const tempC = Number(sensorOverride?.tempC ?? cur.temperature_2m ?? 25);
    const humPct = Number(sensorOverride?.hum ?? cur.relative_humidity_2m ?? 50);
    const precip = Number(cur.precipitation ?? 0);
    const wind = Number(cur.wind_speed_10m ?? 10);
    const soil = Number(cur.soil_moisture_0_to_7cm ?? 0.22);
    const pm25 = Number(ac.pm2_5 ?? 20);
    const pm10 = Number(ac.pm10 ?? 40);
    const usAqi = Number(ac.us_aqi ?? 55);

    const hrPrecip: number[] = (hr.precipitation ?? []).slice(0, 6);
    const precip6h = hrPrecip.reduce((a, b) => a + Number(b ?? 0), 0);
    const hrTemp: Array<number | null> = (hr.temperature_2m ?? []).slice(0, 6);
    const tempTrend =
      hrTemp.length >= 2 && hrTemp[0] != null && hrTemp[hrTemp.length - 1] != null
        ? Number(hrTemp[hrTemp.length - 1]) - Number(hrTemp[0])
        : 0;
    const hrPm: Array<number | null> = (ah.pm2_5 ?? []).slice(0, 6);
    const pm25Slope =
      hrPm.length >= 2 && hrPm[0] != null && hrPm[hrPm.length - 1] != null
        ? (Number(hrPm[hrPm.length - 1]) - Number(hrPm[0])) / Math.max(1, hrPm.length - 1)
        : 0;
    const uvMax = Number(dy.uv_index_max?.[0] ?? 5);
    const tempMax = Number(dy.temperature_2m_max?.[0] ?? tempC);
    const rain7d = ((dy.precipitation_sum ?? []) as number[]).slice(0, 7).reduce((a, b) => a + Number(b ?? 0), 0);
    const et0 = Number(dy.et0_fao_evapotranspiration?.[0] ?? 4);

    const rep = idx === 0 ? counts : { FLOOD: 0, HEAT: 0, AQI: 0, WATER: 0 };
    const fPred = predictLogistic(WEIGHTS.classifiers.FLOOD, [precip, precip6h, soil, humPct, dischargeRatio, rep.FLOOD], WEIGHTS.featureNames.FLOOD);
    const hPred = predictLogistic(WEIGHTS.classifiers.HEAT, [tempC, humPct, uvMax, wind, tempTrend, rep.HEAT], WEIGHTS.featureNames.HEAT);
    const aPred = predictLogistic(WEIGHTS.classifiers.AQI, [pm25, pm10, wind, humPct, pm25Slope, rep.AQI], WEIGHTS.featureNames.AQI);
    const wPred = predictLogistic(WEIGHTS.classifiers.WATER, [rain7d, soil, tempMax, et0, humPct, rep.WATER], WEIGHTS.featureNames.WATER);
    const predAqi24 = predictAqi24(pm25, pm10, wind, pm25Slope, humPct);

    const probs: Record<HazardKey, number> = {
      FLOOD: fPred.prob,
      HEAT: hPred.prob,
      AQI: aPred.prob,
      WATER: wPred.prob
    };
    const dominant = (Object.keys(probs) as HazardKey[]).sort((a, b) => probs[b] - probs[a])[0];
    const maxProb = probs[dominant];

    sectors.push({
      id,
      label: id === 'CENTER' ? loc.label : label,
      lat: Math.round((loc.lat + dlat) * 10000) / 10000,
      lon: Math.round((loc.lon + dlon) * 10000) / 10000,
      dominantHazard: dominant,
      maxProbability: Math.round(maxProb * 10000) / 10000,
      riskLevel: riskLevel(maxProb),
      transferRecommended: maxProb >= 0.45,
      probabilities: {
        FLOOD: Math.round(probs.FLOOD * 10000) / 10000,
        HEAT: Math.round(probs.HEAT * 10000) / 10000,
        AQI: Math.round(probs.AQI * 10000) / 10000,
        WATER: Math.round(probs.WATER * 10000) / 10000
      },
      tempC: Math.round(tempC * 10) / 10,
      heatIndexC: heatIndexC(tempC, humPct),
      precipMmHr: Math.round(precip * 10) / 10,
      usAqi: Math.round(usAqi),
      predictedAqi24h: predAqi24,
      soilMoisture: Math.round(soil * 1000) / 1000
    });

    if (idx === 0) {
      centerPreds = {
        FLOOD: { probability: Math.round(fPred.prob * 10000) / 10000, level: riskLevel(fPred.prob), drivers: fPred.drivers },
        HEAT: { probability: Math.round(hPred.prob * 10000) / 10000, level: riskLevel(hPred.prob), drivers: hPred.drivers },
        AQI: { probability: Math.round(aPred.prob * 10000) / 10000, level: riskLevel(aPred.prob), drivers: aPred.drivers },
        WATER: { probability: Math.round(wPred.prob * 10000) / 10000, level: riskLevel(wPred.prob), drivers: wPred.drivers }
      };
      centerCurrent = {
        tempC: Math.round(tempC * 10) / 10,
        humidityPct: Math.round(humPct),
        precipMmHr: Math.round(precip * 10) / 10,
        precip6hMm: Math.round(precip6h * 10) / 10,
        windKmh: Math.round(wind * 10) / 10,
        soilMoisture: Math.round(soil * 1000) / 1000,
        usAqi: Math.round(usAqi),
        pm25: Math.round(pm25 * 10) / 10,
        pm10: Math.round(pm10 * 10) / 10,
        pm25Slope: Math.round(pm25Slope * 100) / 100,
        predictedAqi24h: predAqi24,
        heatIndexC: heatIndexC(tempC, humPct),
        riverDischarge,
        dischargeRatio: Math.round(dischargeRatio * 100) / 100,
        rain7dMm: Math.round(rain7d * 10) / 10,
        et0Mm: Math.round(et0 * 100) / 100
      };
      const times: string[] = (hr.time ?? []).slice(0, 24);
      hourly = times.map((time, i) => ({
        time,
        tempC: hr.temperature_2m?.[i] ?? null,
        precipProb: hr.precipitation_probability?.[i] ?? 0,
        precipMm: hr.precipitation?.[i] ?? 0,
        usAqi: ah.us_aqi?.[i] ?? null
      }));
      const dates: string[] = (dy.time ?? []).slice(0, 7);
      daily = dates.map((date, i) => ({
        date,
        weatherCode: dy.weather_code?.[i] ?? 0,
        tempMaxC: dy.temperature_2m_max?.[i] ?? 0,
        tempMinC: dy.temperature_2m_min?.[i] ?? 0,
        precipProbPct: dy.precipitation_probability_max?.[i] ?? 0,
        precipSumMm: dy.precipitation_sum?.[i] ?? 0,
        uvMax: dy.uv_index_max?.[i] ?? 0,
        windMaxKmh: dy.wind_speed_10m_max?.[i] ?? 0,
        et0Mm: dy.et0_fao_evapotranspiration?.[i] ?? 0
      }));
    }
  });

  const center = sectors[0];
  const targets = sectors.filter((s) => s.transferRecommended);
  const ttl = center.maxProbability >= 0.72 ? 5 : center.maxProbability >= 0.45 ? 3 : 2;
  const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
  const wireMessage = `${loc.label}: ${center.dominantHazard} ${Math.round(center.maxProbability * 100)}% (${center.riskLevel}). T=${centerCurrent!.tempC}C AQI=${centerCurrent!.usAqi}->${Math.round(centerCurrent!.predictedAqi24h)}. Sec:${(targets.length ? targets : [center]).map((s) => s.id).join(',')}`.slice(0, 155);

  return {
    engine: 'BROWSER_EDGE_ML',
    fetchedAt: Date.now(),
    elapsedMs,
    location: { lat: loc.lat, lon: loc.lon, label: loc.label },
    current: centerCurrent!,
    predictions: centerPreds!,
    sectors,
    recommendedTransferRegions: targets.map((s) => s.id),
    hourly,
    daily,
    draftAlert: {
      hazard: center.dominantHazard,
      probability: center.maxProbability,
      riskLevel: center.riskLevel,
      recommendedTtl: ttl,
      wireMessage,
      confidencePct: Math.round(Math.max(25, Math.min(96, center.maxProbability * 100)))
    },
    trace: [
      {
        agent: 'COLLECTOR',
        title: '1. Collector Agent',
        summary: `Swept 5 dynamic sectors around ${loc.label} via Open-Meteo Forecast, Air Quality & River Flood APIs.`,
        details: [
          `Rain 6h: ${centerCurrent!.precip6hMm} mm · Soil moisture: ${centerCurrent!.soilMoisture}`,
          `PM2.5: ${centerCurrent!.pm25} µg/m³ · River discharge ratio: ${centerCurrent!.dischargeRatio}×`,
          `Field reports clustered: ${Object.values(counts).reduce((a, b) => a + b, 0)}`
        ]
      },
      {
        agent: 'ML_PREDICTOR',
        title: '2. ML Predictor Agent (In-Browser Edge ML)',
        summary: 'Ran exported trainedWeights.json (4 Logistic Regression classifiers + AQI 24h Ridge Regressor).',
        details: [
          `Flood ${Math.round(centerPreds!.FLOOD.probability * 100)}% · Heat ${Math.round(centerPreds!.HEAT.probability * 100)}% · AQI ${Math.round(centerPreds!.AQI.probability * 100)}% · Water ${Math.round(centerPreds!.WATER.probability * 100)}%`,
          `Predicted next-24h AQI peak: ${centerCurrent!.predictedAqi24h}`
        ]
      },
      {
        agent: 'REGION_ROUTER',
        title: '3. Transfer-Region Planner Agent',
        summary: `Flagged ${targets.length} of 5 dynamic sectors for alert transfer.`,
        details: [
          targets.length > 0
            ? `Targets: ${targets.map((s) => `${s.id} (${Math.round(s.maxProbability * 100)}%)`).join(', ')}`
            : 'No sector above 45% threshold — routine watch only.',
          `Recommended mesh TTL: ${ttl}`
        ]
      },
      {
        agent: 'SYNTHESIZER',
        title: '4. Alert Synthesizer Agent (Human Gate Enforced)',
        summary: 'Compressed draft payload awaiting Coordinator approval & Ed25519 signature.',
        details: [`Draft size: ${new TextEncoder().encode(wireMessage).length} bytes`, 'Autonomous broadcast blocked.']
      }
    ],
    modelMetrics: {
      classifiers: {
        FLOOD: WEIGHTS.classifiers.FLOOD.metrics,
        HEAT: WEIGHTS.classifiers.HEAT.metrics,
        AQI: WEIGHTS.classifiers.AQI.metrics,
        WATER: WEIGHTS.classifiers.WATER.metrics
      },
      aqiNext24h: WEIGHTS.regressors.aqiNext24h.metrics
    }
  };
}
