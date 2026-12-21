import { useState } from 'react';
import {
  QrCode,
  MessageSquare,
  Sun,
  CloudRain,
  MapPin,
  CheckCircle2,
  Thermometer,
  Wind,
  Droplets,
  AlertTriangle,
  ChevronRight,
  CloudFog,
  Zap,
  Cloud,
  Sparkles,
  Navigation,
  Pin
} from 'lucide-react';
import type {
  AnalysisResult,
  GeoLocation,
  HazardKey,
  MeshPacket,
  SachetFeedBundle,
  SectorAssessment
} from '../types';
import { LocationPicker } from '../components/LocationPicker';
import { decodeWmo } from '../lib/locationService';
import { buildSmsUri } from '../lib/packet';
import { computeSafeZoneGuidance } from '../lib/safeZone';

interface PublicPortalPageProps {
  location: GeoLocation | null;
  analysis: AnalysisResult | null;
  sachet: SachetFeedBundle | null;
  packets: MeshPacket[];
  analyzing: boolean;
  locError: string | null;
  onUseGps: () => void;
  onSelectLocation: (loc: GeoLocation) => void;
  onRefresh: () => void;
  onShowQr: (p: MeshPacket) => void;
}

function getSimpleSteps(hazard: HazardKey): string[] {
  if (hazard === 'FLOOD') {
    return [
      'Move away from flooded roads, drains, and low-lying ground.',
      'Shift essential documents and electronics above floor level.',
      'Turn off ground-level electricity if water enters indoors.'
    ];
  }
  if (hazard === 'HEAT') {
    return [
      'Stay indoors or in shade between 12 PM and 4 PM.',
      'Drink clean water or ORS regularly.',
      'Check on elderly family members and children.'
    ];
  }
  if (hazard === 'AQI') {
    return [
      'Keep windows closed during hazy or smoky hours.',
      'Wear a fitted N95 mask when stepping outdoors.',
      'Limit strenuous outdoor activity until air improves.'
    ];
  }
  return [
    'Reserve stored water for drinking and cooking first.',
    'Pause non-essential washing and outdoor water use.',
    'Follow official local water-supply updates.'
  ];
}

function describeSectorProblem(s: SectorAssessment): { headline: string; details: string } {
  const pct = Math.round(s.maxProbability * 100);
  if (s.riskLevel === 'LOW' && s.usAqi < 100 && s.precipMmHr < 5 && s.heatIndexC < 38) {
    return {
      headline: 'No major weather or air hazard right now',
      details: `${s.label} is within low-risk range (Temp ${s.tempC}°C, AQI ${s.usAqi}, Rain ${s.precipMmHr} mm/hr). Primary factor: ${s.dominantHazard} (${pct}%).`
    };
  }
  if (s.dominantHazard === 'AQI' || s.usAqi >= 150) {
    return {
      headline: s.usAqi >= 200 ? 'Poor / Hazardous Air Quality' : 'Elevated Air Pollution (AQI)',
      details: `Current US AQI is ${s.usAqi} (expected around ${Math.round(s.predictedAqi24h)} in 24 hours).`
    };
  }
  if (s.dominantHazard === 'FLOOD' || s.precipMmHr >= 10) {
    return {
      headline: s.riskLevel === 'CRITICAL' ? 'High Flash-Flood & Waterlogging Risk' : 'Wet Weather & Drainage Watch',
      details: `Rainfall rate is ${s.precipMmHr} mm/hr with soil moisture at ${s.soilMoisture}.`
    };
  }
  if (s.dominantHazard === 'HEAT' || s.heatIndexC >= 38) {
    return {
      headline: s.riskLevel === 'CRITICAL' ? 'Severe Heat Stress Risk' : 'Warm / High Heat Index Advisory',
      details: `Temperature is ${s.tempC}°C and feels like ${s.heatIndexC}°C.`
    };
  }
  return {
    headline: s.riskLevel === 'CRITICAL' ? 'High Water Stress / Dry Conditions' : 'Dry Conditions — Conserve Water',
    details: `Surface soil moisture is low (${s.soilMoisture}) with ${s.precipMmHr} mm/hr recent rain.`
  };
}

function buildLiveWeatherEvents(analysis: AnalysisResult) {
  const today = analysis.daily[0];
  const code = today?.weatherCode ?? 0;
  const uv = today?.uvMax ?? 0;
  const cur = analysis.current;
  const events: Array<{ title: string; status: 'ACTIVE' | 'WATCH' | 'NORMAL'; detail: string; tip: string; kind: 'fog' | 'sun' | 'cloud' | 'rain' | 'storm' | 'aqi' | 'wind' }> = [];

  if (code === 45 || code === 48 || (cur.humidityPct >= 82 && cur.windKmh <= 7 && cur.tempC <= 22)) {
    events.push({ title: 'Dense Fog / Low Visibility', status: 'ACTIVE', detail: `Humidity ${cur.humidityPct}% · Wind ${cur.windKmh} km/h`, tip: 'Use fog lamps and allow extra travel time.', kind: 'fog' });
  } else if (cur.usAqi >= 150) {
    events.push({ title: 'Haze / Poor Air Quality', status: cur.usAqi >= 200 ? 'ACTIVE' : 'WATCH', detail: `US AQI ${cur.usAqi} · PM2.5 ${cur.pm25} µg/m³`, tip: 'Wear a fitted N95 mask outdoors.', kind: 'aqi' });
  }
  if (code === 0 || code === 1 || uv >= 6) {
    events.push({ title: uv >= 7 ? 'Strong Sunlight (High UV)' : 'Clear Sunlight', status: uv >= 7 ? 'WATCH' : 'NORMAL', detail: `UV ${uv} · Max ${today ? Math.round(today.tempMaxC) : Math.round(cur.tempC)}°C`, tip: uv >= 7 ? 'Use shade, cap, and water midday.' : 'Bright outdoor visibility today.', kind: 'sun' });
  } else if (code === 2 || code === 3) {
    events.push({ title: code === 3 ? 'Overcast Sky' : 'Partly Cloudy', status: 'NORMAL', detail: `${decodeWmo(code)} · ${cur.tempC}°C`, tip: 'Mild glare; watch rain and air updates.', kind: 'cloud' });
  }
  if (code >= 95) {
    events.push({ title: 'Thunderstorm', status: 'ACTIVE', detail: `Rain 6h ${cur.precip6hMm} mm · Wind ${cur.windKmh} km/h`, tip: 'Stay indoors away from trees and poles.', kind: 'storm' });
  } else if (cur.precipMmHr > 0 || cur.precip6hMm >= 2 || (code >= 51 && code <= 82)) {
    events.push({ title: cur.precip6hMm >= 15 ? 'Heavy Rain' : 'Light Rain', status: cur.precip6hMm >= 15 ? 'ACTIVE' : 'WATCH', detail: `${cur.precipMmHr} mm/hr · 6h ${cur.precip6hMm} mm`, tip: 'Avoid waterlogged low-lying roads.', kind: 'rain' });
  }
  events.push({
    title: cur.windKmh >= 30 ? 'Strong Winds' : cur.windKmh <= 5 ? 'Calm / Low Wind' : 'Light Breeze',
    status: cur.windKmh >= 30 ? 'WATCH' : 'NORMAL',
    detail: `Wind ${cur.windKmh} km/h · Humidity ${cur.humidityPct}%`,
    tip: cur.windKmh <= 5 ? 'Low wind can trap local haze.' : 'Monitor local outdoor conditions.',
    kind: 'wind'
  });
  if (cur.soilMoisture < 0.14 && cur.rain7dMm < 5) {
    events.push({ title: 'Dry Soil / Low Moisture', status: 'WATCH', detail: `Soil ${cur.soilMoisture} · 7d rain ${cur.rain7dMm} mm`, tip: 'Conserve drinking water.', kind: 'sun' });
  }
  return events;
}

export function PublicPortalPage({
  location,
  analysis,
  sachet,
  packets,
  analyzing,
  locError,
  onUseGps,
  onSelectLocation,
  onRefresh,
  onShowQr
}: PublicPortalPageProps) {
  const [selectedSectorId, setSelectedSectorId] = useState<string>('CENTER');
  const verifiedAlerts = packets.filter((p) => p.type === 'ALERT' && p.status === 'VERIFIED');
  const nearbySachet = (sachet?.alerts ?? []).filter(
    (a) => (a.distanceKm == null ? false : a.distanceKm <= 350)
  );
  const safeGuidance = analysis
    ? computeSafeZoneGuidance(analysis, verifiedAlerts, nearbySachet)
    : null;

  const activeSector =
    analysis?.sectors.find((s) => s.id === selectedSectorId) ?? analysis?.sectors[0] ?? null;

  return (
    <div className="stack-lg">
      <div className="page-head fade-up">
        <div>
          <h1 className="page-title">
            {safeGuidance?.hasActiveAlert ? 'Active Safety Alert' : 'Climate Status & Forecast'}
          </h1>
          <p className="subtitle">
            {safeGuidance?.hasActiveAlert
              ? 'Alert pinned at top with safe-zone movement guidance based on your location.'
              : 'All clear right now — showing regular climate forecast and nearby area status.'}
          </p>
        </div>
        <span className={`chip ${safeGuidance?.hasActiveAlert ? 'crit' : 'ok'}`}>
          {safeGuidance?.hasActiveAlert ? <AlertTriangle size={12} /> : <CheckCircle2 size={12} />}
          {safeGuidance?.hasActiveAlert ? 'Alert Active' : 'No Active Alert'}
        </span>
      </div>

      <LocationPicker
        location={location}
        analyzing={analyzing}
        error={locError}
        onUseGps={onUseGps}
        onSelectLocation={onSelectLocation}
        onRefresh={onRefresh}
      />

      {!analysis ? (
        <div className="empty">
          <MapPin size={26} color="var(--cyan)" style={{ marginBottom: 8 }} />
          <div style={{ fontWeight: 700, fontSize: 15 }}>Enable Location for Nearby Alerts &amp; Safe-Zone Guidance</div>
          <p className="muted" style={{ maxWidth: 460, margin: '6px auto 0' }}>
            Allow GPS or search any city above. On alert days, warnings are pinned at the top with directions to the safest nearby sector. On calm days, you see the regular climate forecast.
          </p>
        </div>
      ) : (
        <>
          {/* ========== PINNED ALERT + SAFE-ZONE GUIDANCE (ONLY WHEN ALERT ACTIVE) ========== */}
          {safeGuidance?.hasActiveAlert ? (
            <div className="pinned-alert-card fade-up" role="alert">
              <div className="card-head" style={{ marginBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="chip crit"><Pin size={11} /> PINNED ALERT</span>
                  <strong style={{ fontSize: 16 }}>
                    {verifiedAlerts[0]?.hazard ?? safeGuidance.currentSector.dominantHazard} Alert in Your Region
                  </strong>
                </div>
                <span className="tiny mono">{new Date(analysis.fetchedAt).toLocaleTimeString()}</span>
              </div>

              <div className="btn-row" style={{ marginBottom: 12 }}>
                {safeGuidance.alertReasons.map((r) => (
                  <span key={r} className="chip warn" style={{ fontSize: 11 }}>{r}</span>
                ))}
              </div>

              {/* Safe Relocation Guidance Box */}
              <div className="safe-zone-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 13.5, color: 'var(--emerald)' }}>
                      <Navigation size={15} /> Safest Nearby Area: {safeGuidance.directionLabel}
                    </div>
                    <p style={{ margin: '5px 0 0', fontSize: 13, color: 'var(--text)' }}>
                      {safeGuidance.summary}
                    </p>
                  </div>
                  <a
                    href={safeGuidance.mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-emerald btn-sm"
                  >
                    <Navigation size={13} /> Open Directions
                  </a>
                </div>
              </div>

              {/* Pinned Verified Emergency Alerts */}
              {verifiedAlerts.map((a) => (
                <div key={a.id} className="alert-item crit" style={{ marginTop: 10, marginBottom: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <div className="btn-row">
                      <span className="chip ok"><CheckCircle2 size={11} /> Verified Official Alert</span>
                      <span className="chip cyan">{a.hazard}</span>
                      <span className="tiny mono">Areas: {a.sectors.join(', ')}</span>
                    </div>
                    <div className="btn-row">
                      <button className="btn btn-sm" onClick={() => onShowQr(a)}><QrCode size={12} /> QR</button>
                      <a className="btn btn-sm" href={buildSmsUri(a)}><MessageSquare size={12} /> SMS</a>
                    </div>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 14, marginTop: 6 }}>{a.msg}</div>
                  {a.hazard !== 'SOS' && a.hazard !== 'RUMOR' && (
                    <ul style={{ margin: '7px 0 0', paddingLeft: 18, fontSize: 12.5, color: 'var(--text-soft)' }}>
                      {getSimpleSteps(a.hazard).map((st) => <li key={st} style={{ marginBottom: 3 }}>{st}</li>)}
                    </ul>
                  )}
                </div>
              ))}

              {/* Nearby Official SACHET Warnings */}
              {nearbySachet.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <div className="tiny" style={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>
                    Nearby Official SACHET (NDMA) Warnings
                  </div>
                  <div className="grid-2" style={{ gap: 8 }}>
                    {nearbySachet.slice(0, 4).map((al) => (
                      <div key={al.id} className="metric-box" style={{ padding: 10, borderLeft: '3px solid var(--red)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                          <strong style={{ fontSize: 12.5 }}>{al.eventType}</strong>
                          <span className="tiny mono">{al.distanceKm} km</span>
                        </div>
                        <div className="tiny" style={{ color: 'var(--text-soft)', marginTop: 3 }}>{al.area}</div>
                        <div className="tiny mono" style={{ marginTop: 3 }}>{al.source} · {al.endTime}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* ========== NON-ALERT CALM DAY STATUS ========== */
            <div className="card fade-up" style={{ borderColor: 'rgba(16,185,129,0.38)', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <CheckCircle2 size={22} color="var(--emerald)" />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14.5 }}>All Clear — No Active Disaster Alerts Nearby</div>
                  <div className="tiny">Showing today&apos;s regular climate forecast &amp; conditions. You&apos;ll receive instant alerts automatically if risk rises.</div>
                </div>
              </div>
              <span className="chip ok">Routine Climate Day</span>
            </div>
          )}

          {/* Live Climate Snapshot */}
          <div className="grid-4 fade-up">
            <div className="metric-box card">
              <div className="metric-lbl"><Thermometer size={11} style={{ verticalAlign: -1 }} /> Temperature</div>
              <div className="metric-val" style={{ color: '#fbbf24' }}>{analysis.current.tempC}°C</div>
              <div className="tiny">Feels like {analysis.current.heatIndexC}°C</div>
            </div>
            <div className="metric-box card">
              <div className="metric-lbl"><Wind size={11} style={{ verticalAlign: -1 }} /> Air Quality</div>
              <div className="metric-val" style={{ color: '#a78bfa' }}>AQI {analysis.current.usAqi}</div>
              <div className="tiny">PM2.5 {analysis.current.pm25} µg/m³ · 24h: {Math.round(analysis.current.predictedAqi24h)}</div>
            </div>
            <div className="metric-box card">
              <div className="metric-lbl"><Droplets size={11} style={{ verticalAlign: -1 }} /> Humidity &amp; Rain</div>
              <div className="metric-val" style={{ color: '#38bdf8' }}>{analysis.current.humidityPct}%</div>
              <div className="tiny">Rain (6h): {analysis.current.precip6hMm} mm</div>
            </div>
            <div className="metric-box card">
              <div className="metric-lbl"><Wind size={11} style={{ verticalAlign: -1 }} /> Wind Speed</div>
              <div className="metric-val" style={{ color: '#34d399' }}>{analysis.current.windKmh} km/h</div>
              <div className="tiny">Updated {new Date(analysis.fetchedAt).toLocaleTimeString()}</div>
            </div>
          </div>

          {/* 7-Day Climate Forecast */}
          <div className="card fade-up">
            <div className="card-head">
              <h2 className="card-title"><Sun size={16} color="#fbbf24" /> 7-Day Climate Forecast</h2>
              <span className="chip cyan">Regular Outlook</span>
            </div>
            <div className="grid-7">
              {analysis.daily.map((d, idx) => (
                <div key={d.date} className="metric-box" style={{ padding: 10 }}>
                  <div className="tiny" style={{ fontWeight: 700, color: 'var(--text)' }}>
                    {idx === 0 ? 'Today' : new Date(`${d.date}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' })}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, margin: '6px 0 4px', fontSize: 12, color: d.precipSumMm >= 5 ? '#38bdf8' : 'var(--amber)' }}>
                    {d.precipSumMm >= 5 ? <CloudRain size={14} /> : <Sun size={14} />}
                    <span>{decodeWmo(d.weatherCode)}</span>
                  </div>
                  <div className="mono" style={{ fontSize: 14, fontWeight: 700 }}>
                    {Math.round(d.tempMaxC)}° <span className="tiny">/ {Math.round(d.tempMinC)}°C</span>
                  </div>
                  <div className="tiny" style={{ marginTop: 2 }}>Rain {d.precipProbPct}%</div>
                </div>
              ))}
            </div>
          </div>

          {/* Weather & Sky Events */}
          <div className="card fade-up">
            <div className="card-head">
              <h2 className="card-title"><Sparkles size={16} color="var(--cyan)" /> Weather &amp; Active Events</h2>
              <span className="chip cyan">Live Events</span>
            </div>
            <div className="events-grid">
              {buildLiveWeatherEvents(analysis).map((ev) => {
                const icon =
                  ev.kind === 'fog' ? <CloudFog size={18} color="#94a3b8" /> :
                  ev.kind === 'sun' ? <Sun size={18} color="#fbbf24" /> :
                  ev.kind === 'cloud' ? <Cloud size={18} color="var(--muted)" /> :
                  ev.kind === 'rain' ? <CloudRain size={18} color="#38bdf8" /> :
                  ev.kind === 'storm' ? <Zap size={18} color="#f87171" /> :
                  ev.kind === 'aqi' ? <CloudFog size={18} color="#a78bfa" /> :
                  <Wind size={18} color="#34d399" />;
                return (
                  <div key={ev.title} className={`event-card status-${ev.status.toLowerCase()}`}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 13 }}>{icon} {ev.title}</span>
                      <span className={`chip ${ev.status === 'ACTIVE' ? 'crit' : ev.status === 'WATCH' ? 'warn' : 'ok'}`} style={{ fontSize: 9.5, padding: '1px 6px' }}>{ev.status}</span>
                    </div>
                    <div className="tiny mono" style={{ marginTop: 5, color: 'var(--text-soft)' }}>{ev.detail}</div>
                    <div className="tiny" style={{ marginTop: 4 }}>{ev.tip}</div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Interactive Nearby Area Buttons */}
          <div className="card fade-up">
            <div className="card-head">
              <h2 className="card-title">Nearby Area Status</h2>
              <span className="tiny">Tap any area to see the problem &amp; what to do</span>
            </div>
            <div className="grid-5" role="tablist">
              {analysis.sectors.map((s) => {
                const isSelected = activeSector?.id === s.id;
                const isSafePick = safeGuidance?.recommendedSector.id === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedSectorId(s.id)}
                    className={`sector-btn ${isSelected ? 'active' : ''} risk-${s.riskLevel.toLowerCase()}`}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, width: '100%' }}>
                      <strong style={{ fontSize: 12.5 }}>{s.id}</strong>
                      <span className={`chip ${s.riskLevel === 'CRITICAL' ? 'crit' : s.riskLevel === 'ELEVATED' ? 'warn' : 'ok'}`} style={{ fontSize: 9.5, padding: '1px 6px' }}>
                        {isSafePick && safeGuidance?.hasActiveAlert ? 'SAFEST' : s.riskLevel}
                      </span>
                    </div>
                    <div className="mono" style={{ fontSize: 16, fontWeight: 700, marginTop: 6 }}>{s.tempC}°C</div>
                    <div className="tiny">AQI {s.usAqi} · Rain {s.precipMmHr} mm/hr</div>
                    <div className="sector-btn-foot">
                      <span>{isSelected ? 'Viewing details' : 'View details'}</span>
                      <ChevronRight size={12} />
                    </div>
                  </button>
                );
              })}
            </div>

            {activeSector && (() => {
              const info = describeSectorProblem(activeSector);
              const steps = getSimpleSteps(activeSector.dominantHazard);
              return (
                <div className="sector-detail fade-up">
                  <div className="card-head" style={{ marginBottom: 10 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>{activeSector.id} — {activeSector.label}</h3>
                        <span className={`chip ${activeSector.riskLevel === 'CRITICAL' ? 'crit' : activeSector.riskLevel === 'ELEVATED' ? 'warn' : 'ok'}`}>{activeSector.riskLevel}</span>
                      </div>
                      <div className="tiny mono" style={{ marginTop: 3 }}>
                        {activeSector.lat.toFixed(3)}°N, {activeSector.lon.toFixed(3)}°E · AQI {activeSector.usAqi} → {Math.round(activeSector.predictedAqi24h)} · Rain {activeSector.precipMmHr} mm/hr
                      </div>
                    </div>
                  </div>
                  <div className="grid-2" style={{ gap: 12 }}>
                    <div className="metric-box" style={{ padding: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, color: 'var(--amber)' }}>
                        <AlertTriangle size={14} /> What is the problem?
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 13, marginTop: 5 }}>{info.headline}</div>
                      <p className="muted" style={{ margin: '4px 0 0', fontSize: 12.5 }}>{info.details}</p>
                    </div>
                    <div className="metric-box" style={{ padding: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, color: 'var(--emerald)' }}>
                        <CheckCircle2 size={14} /> What to do
                      </div>
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5, color: 'var(--text)' }}>
                        {steps.map((st) => <li key={st} style={{ marginBottom: 3 }}>{st}</li>)}
                      </ul>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </>
      )}
    </div>
  );
}
