import type { AnalysisResult, MeshPacket, SachetAlert, SectorAssessment } from '../types';

export interface SafeZoneRecommendation {
  hasActiveAlert: boolean;
  alertReasons: string[];
  recommendedSector: SectorAssessment;
  currentSector: SectorAssessment;
  directionLabel: string;
  mapsUrl: string;
  summary: string;
}

const DIRECTION_LABELS: Record<string, string> = {
  CENTER: 'Stay in current area',
  NORTH: 'Move North (~12 km)',
  SOUTH: 'Move South (~12 km)',
  EAST: 'Move East (~12 km)',
  WEST: 'Move West (~12 km)'
};

/**
 * Evaluates whether the user is experiencing an active nearby alert and picks
 * the lowest-risk surrounding sector so mobile users get clear relocation guidance.
 */
export function computeSafeZoneGuidance(
  analysis: AnalysisResult,
  verifiedAlerts: MeshPacket[],
  nearbySachet: SachetAlert[]
): SafeZoneRecommendation {
  const center = analysis.sectors.find((s) => s.id === 'CENTER') ?? analysis.sectors[0];
  const alertReasons: string[] = [];

  if (verifiedAlerts.length > 0) {
    alertReasons.push(`${verifiedAlerts.length} verified emergency alert(s) active`);
  }
  if (nearbySachet.length > 0) {
    alertReasons.push(`${nearbySachet[0].eventType} (${nearbySachet[0].severity}) within ${nearbySachet[0].distanceKm ?? 'nearby'} km`);
  }
  if (center.riskLevel === 'CRITICAL') {
    alertReasons.push(`Critical ${center.dominantHazard} risk (${Math.round(center.maxProbability * 100)}%)`);
  } else if (center.riskLevel === 'ELEVATED') {
    alertReasons.push(`Elevated ${center.dominantHazard} risk (${Math.round(center.maxProbability * 100)}%)`);
  }

  const hasActiveAlert = alertReasons.length > 0;

  // Score each sector so lower = safer to move toward
  const safeScore = (s: SectorAssessment) =>
    s.maxProbability * 100 +
    (s.usAqi / 400) * 18 +
    (s.precipMmHr * 1.4) +
    (verifiedAlerts.some((a) => a.sectors.includes(s.id)) ? 35 : 0);

  const sortedBySafety = [...analysis.sectors].sort((a, b) => safeScore(a) - safeScore(b));
  const best = sortedBySafety[0];
  const directionLabel =
    best.id === center.id
      ? 'Current sector is currently the safest option'
      : DIRECTION_LABELS[best.id] ?? `Move toward ${best.id}`;

  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${best.lat},${best.lon}`;
  const summary =
    best.id === center.id
      ? `${best.label} has the lowest combined risk (${Math.round(best.maxProbability * 100)}%, AQI ${best.usAqi}, Rain ${best.precipMmHr} mm/hr). Shelter in place and follow verified instructions.`
      : `${best.label} shows lower risk (${best.riskLevel}, ${Math.round(best.maxProbability * 100)}%, AQI ${best.usAqi}, Rain ${best.precipMmHr} mm/hr) than your current sector (${center.riskLevel}, ${Math.round(center.maxProbability * 100)}%).`;

  return {
    hasActiveAlert,
    alertReasons,
    recommendedSector: best,
    currentSector: center,
    directionLabel,
    mapsUrl,
    summary
  };
}
