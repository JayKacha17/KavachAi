export type HazardKey = 'FLOOD' | 'HEAT' | 'AQI' | 'WATER';
export type RiskLevel = 'LOW' | 'ELEVATED' | 'CRITICAL';
export type ConnectivityMode = 'ONLINE' | 'LOW_SIGNAL' | 'BLACKOUT';
export type TransportChannel = 'HTTPS' | 'SMS' | 'WIFI_HUB' | 'BLE_MESH' | 'QR_MULE';
export type VerificationStatus = 'VERIFIED' | 'UNVERIFIED' | 'SPOOF_BLOCKED';
export type PublicLens = 'RESIDENT' | 'COMMUTER';

export interface GeoLocation {
  lat: number;
  lon: number;
  label: string;
  country?: string;
  source: 'GPS' | 'SEARCH' | 'CACHED';
  updatedAt: number;
}

export interface FeatureContribution {
  feature: string;
  value: number;
  contribution: number;
}

export interface HazardPrediction {
  probability: number; // 0..1
  level: RiskLevel;
  drivers: FeatureContribution[];
}

export interface SectorAssessment {
  id: string; // CENTER, NORTH, SOUTH, EAST, WEST
  label: string;
  lat: number;
  lon: number;
  dominantHazard: HazardKey;
  maxProbability: number;
  riskLevel: RiskLevel;
  transferRecommended: boolean;
  probabilities: Record<HazardKey, number>;
  tempC: number;
  heatIndexC: number;
  precipMmHr: number;
  usAqi: number;
  predictedAqi24h: number;
  soilMoisture: number;
}

export interface HourlyPoint {
  time: string;
  tempC: number | null;
  precipProb: number | null;
  precipMm: number | null;
  usAqi: number | null;
}

export interface DailyPoint {
  date: string;
  weatherCode: number;
  tempMaxC: number;
  tempMinC: number;
  precipProbPct: number;
  precipSumMm: number;
  uvMax: number;
  windMaxKmh: number;
  et0Mm: number;
}

export interface AgentTraceStep {
  agent: string;
  title: string;
  summary: string;
  details: string[];
}

export interface ClassifierMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  trainSamples: number;
  testSamples: number;
}

export interface AnalysisResult {
  engine: 'PYTHON_ML_SERVER' | 'BROWSER_EDGE_ML';
  fetchedAt: number;
  elapsedMs: number;
  location: { lat: number; lon: number; label: string };
  current: {
    tempC: number;
    humidityPct: number;
    precipMmHr: number;
    precip6hMm: number;
    windKmh: number;
    soilMoisture: number;
    usAqi: number;
    pm25: number;
    pm10: number;
    pm25Slope: number;
    predictedAqi24h: number;
    heatIndexC: number;
    riverDischarge: number | null;
    dischargeRatio: number;
    rain7dMm: number;
    et0Mm: number;
  };
  predictions: Record<HazardKey, HazardPrediction>;
  sectors: SectorAssessment[];
  recommendedTransferRegions: string[];
  hourly: HourlyPoint[];
  daily: DailyPoint[];
  draftAlert: {
    hazard: HazardKey;
    probability: number;
    riskLevel: RiskLevel;
    recommendedTtl: number;
    wireMessage: string;
    confidencePct: number;
  };
  trace: AgentTraceStep[];
  modelMetrics: {
    classifiers: Record<HazardKey, ClassifierMetrics>;
    aqiNext24h: { rmse: number; r2: number; trainSamples: number; testSamples: number };
  };
}

export interface CitizenReport {
  id: string;
  cat: HazardKey | 'SOS';
  sev: 1 | 2 | 3;
  sectorId: string;
  locationLabel: string;
  lat: number;
  lon: number;
  note: string;
  alias: string;
  ts: number;
  transport: TransportChannel;
  synced: boolean;
}

export interface MeshPacket {
  id: string;
  type: 'ALERT' | 'REPORT' | 'SOS';
  place: string;
  sectors: string[];
  hazard: HazardKey | 'SOS' | 'RUMOR';
  sev: 1 | 2 | 3;
  ttl: number;
  ts: number;
  msg: string;
  sourceAlias: string;
  sig?: string;
  transport: TransportChannel;
  status: VerificationStatus;
  hops: number;
}

export interface MeshNode {
  id: string;
  label: string;
  x: number;
  y: number;
  online: boolean;
  riskLevel: RiskLevel;
  transferRecommended: boolean;
  seenIds: string[];
  bufferCount: number;
}

export interface HopEvent {
  id: string;
  from: string;
  to: string;
  action: 'RELAY' | 'DEDUP_DROP' | 'BUFFERED' | 'ACK' | 'SPOOF_DROP';
  ttl: number;
}

export interface PacketLogEntry {
  id: string;
  packetId: string;
  type: MeshPacket['type'];
  transport: TransportChannel;
  direction: 'TX' | 'RX' | 'BLOCKED';
  bytes: number;
  ttl: number;
  status: VerificationStatus;
  route: string;
  ts: number;
}

export interface SachetAlert {
  id: string;
  eventType: string;
  severity: string;
  severityLevel?: string;
  severityColor?: string;
  area: string;
  message: string;
  startTime: string;
  endTime: string;
  source: string;
  lat: number | null;
  lon: number | null;
  distanceKm?: number | null;
}

export interface SachetFeedBundle {
  ok: boolean;
  source: string;
  fetchedAt: number;
  count: number;
  alerts: SachetAlert[];
}

export interface IndiaRegionRisk {
  code: string;
  name: string;
  zone: string;
  lat: number;
  lon: number;
  tempC: number;
  heatIndexC: number;
  humidityPct: number;
  windKmh: number;
  precip6hMm: number;
  rain7dMm: number;
  soilMoisture: number;
  usAqi: number;
  predictedAqi24h: number;
  probabilities: Record<HazardKey, number>;
  dominantHazard: HazardKey;
  maxProbability: number;
  riskLevel: RiskLevel;
  patterns: string[];
}

export interface IndiaOverviewBundle {
  ok: boolean;
  fetchedAt: number;
  summary: {
    monitoredRegions: number;
    criticalCount: number;
    elevatedCount: number;
    lowCount: number;
    sachetAlertCount: number;
    highestRiskRegion: string | null;
    highestHazard: HazardKey | null;
    highestProbability: number;
  };
  regions: IndiaRegionRisk[];
  sachetAlerts: SachetAlert[];
}
