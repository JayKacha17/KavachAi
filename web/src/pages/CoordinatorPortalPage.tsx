import { useState } from 'react';
import {
  Cpu,
  ShieldCheck,
  CheckCircle2,
  RefreshCw,
  KeyRound,
  LogOut,
  Globe2,
  AlertTriangle,
  MapPin,
  ArrowRight
} from 'lucide-react';
import type {
  AnalysisResult,
  GeoLocation,
  HazardKey,
  IndiaOverviewBundle,
  IndiaRegionRisk,
  MeshPacket
} from '../types';
import { LocationPicker } from '../components/LocationPicker';

interface CoordinatorPortalPageProps {
  location: GeoLocation | null;
  analysis: AnalysisResult | null;
  indiaOverview: IndiaOverviewBundle | null;
  loadingIndia: boolean;
  canRetrain: boolean;
  packets: MeshPacket[];
  shortPub: string;
  coordinatorId: string;
  analyzing: boolean;
  locError: string | null;
  onUseGps: () => void;
  onSelectLocation: (loc: GeoLocation) => void;
  onRefresh: () => void;
  onRefreshIndia: () => void;
  onRetrainMl: () => void;
  onApproveAlert: (msg: string, targetSectors: string[]) => void;
  onLogout: () => void;
}

export function CoordinatorPortalPage({
  location,
  analysis,
  indiaOverview,
  loadingIndia,
  canRetrain,
  packets,
  shortPub,
  coordinatorId,
  analyzing,
  locError,
  onUseGps,
  onSelectLocation,
  onRefresh,
  onRefreshIndia,
  onRetrainMl,
  onApproveAlert,
  onLogout
}: CoordinatorPortalPageProps) {
  const [subTab, setSubTab] = useState<'INDIA' | 'GATE' | 'MODELS'>('INDIA');
  const [editedMsg, setEditedMsg] = useState('');
  const [lastStamp, setLastStamp] = useState(0);
  const [selectedSectors, setSelectedSectors] = useState<string[]>([]);

  if (analysis && analysis.fetchedAt !== lastStamp) {
    setLastStamp(analysis.fetchedAt);
    setEditedMsg(analysis.draftAlert.wireMessage);
    setSelectedSectors(
      analysis.recommendedTransferRegions.length > 0 ? analysis.recommendedTransferRegions : ['CENTER']
    );
  }

  const toggleSector = (id: string) => {
    setSelectedSectors((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]
    );
  };

  const inspectIndiaRegion = (r: IndiaRegionRisk) => {
    onSelectLocation({
      lat: r.lat,
      lon: r.lon,
      label: r.name,
      country: 'India',
      source: 'SEARCH',
      updatedAt: Date.now()
    });
    setSubTab('GATE');
  };

  const verifiedCount = packets.filter((p) => p.type === 'ALERT' && p.status === 'VERIFIED').length;

  return (
    <div className="stack-lg">
      <div className="page-head fade-up">
        <div>
          <h1 className="page-title">All-India Government Portal</h1>
          <p className="subtitle">Nationwide live alerts, disaster &amp; bad-climate probabilities, pattern detection, and approval gate.</p>
        </div>
        <div className="btn-row">
          <span className="chip ok"><KeyRound size={12} /> {coordinatorId} · {shortPub}</span>
          <button className="btn btn-sm" onClick={onLogout}><LogOut size={13} /> Sign Out</button>
        </div>
      </div>

      {/* National KPI Summary */}
      <div className="grid-4 fade-up">
        <div className="metric-box card">
          <div className="metric-lbl">All-India SACHET Alerts</div>
          <div className="metric-val" style={{ color: 'var(--amber)' }}>
            {indiaOverview?.summary.sachetAlertCount ?? '—'}
          </div>
          <div className="tiny">Live NDMA CAP feed</div>
        </div>
        <div className="metric-box card">
          <div className="metric-lbl">High-Risk Regions</div>
          <div className="metric-val" style={{ color: 'var(--red)' }}>
            {indiaOverview ? indiaOverview.summary.criticalCount + indiaOverview.summary.elevatedCount : '—'}
          </div>
          <div className="tiny">
            {indiaOverview ? `${indiaOverview.summary.criticalCount} critical · ${indiaOverview.summary.elevatedCount} elevated` : 'Loading…'}
          </div>
        </div>
        <div className="metric-box card">
          <div className="metric-lbl">Highest Event Probability</div>
          <div className="metric-val" style={{ color: 'var(--cyan)' }}>
            {indiaOverview ? `${Math.round(indiaOverview.summary.highestProbability * 100)}%` : '—'}
          </div>
          <div className="tiny">
            {indiaOverview?.summary.highestRiskRegion ? `${indiaOverview.summary.highestRiskRegion} (${indiaOverview.summary.highestHazard})` : 'Scanning India'}
          </div>
        </div>
        <div className="metric-box card">
          <div className="metric-lbl">Approved Broadcasts</div>
          <div className="metric-val" style={{ color: 'var(--emerald)' }}>{verifiedCount}</div>
          <div className="tiny">Ed25519 verified &amp; sent</div>
        </div>
      </div>

      <div className="seg">
        <button className={subTab === 'INDIA' ? 'active' : ''} onClick={() => setSubTab('INDIA')}>
          <Globe2 size={13} style={{ verticalAlign: -2 }} /> All-India Risk &amp; Alerts
        </button>
        <button className={subTab === 'GATE' ? 'active' : ''} onClick={() => setSubTab('GATE')}>
          <ShieldCheck size={13} style={{ verticalAlign: -2 }} /> Approval Gate
        </button>
        <button className={subTab === 'MODELS' ? 'active' : ''} onClick={() => setSubTab('MODELS')}>
          <Cpu size={13} style={{ verticalAlign: -2 }} /> Prediction Models &amp; Patterns
        </button>
      </div>

      {subTab === 'INDIA' ? (
        <div className="stack-md fade-up">
          <div className="card">
            <div className="card-head">
              <div>
                <h2 className="card-title"><Globe2 size={17} color="var(--cyan)" /> All-India Disaster &amp; Climate Probabilities</h2>
                <div className="tiny">Sorted by highest predicted event probability across 12 Indian climate zones</div>
              </div>
              <button className="btn btn-sm" onClick={onRefreshIndia} disabled={loadingIndia}>
                <RefreshCw size={13} /> {loadingIndia ? 'Refreshing…' : 'Refresh India'}
              </button>
            </div>

            {!indiaOverview ? (
              <p className="muted">Loading live All-India probability matrix…</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Region</th>
                      <th>Risk</th>
                      <th>Flood</th>
                      <th>Heat</th>
                      <th>AQI</th>
                      <th>Water</th>
                      <th>Temp / AQI</th>
                      <th>Detected Patterns</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {indiaOverview.regions.map((r) => (
                      <tr key={r.code}>
                        <td>
                          <strong>{r.name}</strong>
                          <div className="tiny">{r.zone}</div>
                        </td>
                        <td>
                          <span className={`chip ${r.riskLevel === 'CRITICAL' ? 'crit' : r.riskLevel === 'ELEVATED' ? 'warn' : 'ok'}`} style={{ fontSize: 10 }}>
                            {r.riskLevel}
                          </span>
                        </td>
                        <td className="mono">{Math.round(r.probabilities.FLOOD * 100)}%</td>
                        <td className="mono">{Math.round(r.probabilities.HEAT * 100)}%</td>
                        <td className="mono">{Math.round(r.probabilities.AQI * 100)}%</td>
                        <td className="mono">{Math.round(r.probabilities.WATER * 100)}%</td>
                        <td className="mono tiny">{r.tempC}°C · {r.usAqi}</td>
                        <td className="tiny" style={{ whiteSpace: 'normal', maxWidth: 190 }}>
                          {r.patterns.join(' · ')}
                        </td>
                        <td>
                          <button className="btn btn-sm" onClick={() => inspectIndiaRegion(r)}>
                            Review <ArrowRight size={11} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <h2 className="card-title"><AlertTriangle size={16} color="var(--amber)" /> Nationwide Official SACHET Alerts</h2>
              <span className="chip cyan">{indiaOverview?.sachetAlerts.length ?? 0} Active</span>
            </div>
            {!indiaOverview || indiaOverview.sachetAlerts.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>No SACHET alerts loaded yet.</p>
            ) : (
              <div className="grid-2" style={{ gap: 10 }}>
                {indiaOverview.sachetAlerts.slice(0, 10).map((al) => (
                  <div key={al.id} className="metric-box" style={{ padding: 11, borderLeft: `3px solid ${al.severity === 'ALERT' || al.severity === 'WARNING' ? 'var(--red)' : 'var(--amber)'}` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 12.5 }}>{al.eventType}</strong>
                      <span className={`chip ${al.severity === 'ALERT' || al.severity === 'WARNING' ? 'crit' : 'warn'}`} style={{ fontSize: 9.5, padding: '1px 6px' }}>{al.severity}</span>
                    </div>
                    <div className="tiny" style={{ color: 'var(--text-soft)', marginTop: 4 }}>{al.area}</div>
                    <div className="tiny mono" style={{ marginTop: 4 }}>{al.source} · {al.endTime}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : subTab === 'GATE' ? (
        <div className="stack-md">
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
              <MapPin size={24} color="var(--cyan)" style={{ marginBottom: 8 }} />
              <div style={{ fontWeight: 700 }}>Select a Region From All-India Risk or Search Above</div>
            </div>
          ) : (
            <div className="grid-asym">
              <div className="card">
                <div className="card-head">
                  <h2 className="card-title"><Cpu size={16} color="var(--cyan)" /> Event Probability &amp; Pattern Drivers</h2>
                  <span className="chip cyan">{analysis.location.label}</span>
                </div>
                <div className="grid-2">
                  {(['FLOOD', 'HEAT', 'AQI', 'WATER'] as HazardKey[]).map((h) => {
                    const pred = analysis.predictions[h];
                    const pct = Math.round(pred.probability * 100);
                    const col = pred.level === 'CRITICAL' ? '#ef4444' : pred.level === 'ELEVATED' ? '#f59e0b' : '#10b981';
                    return (
                      <div key={h} className="metric-box">
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <strong style={{ fontSize: 12.5 }}>{h}</strong>
                          <span className="mono" style={{ fontWeight: 800, color: col }}>{pct}%</span>
                        </div>
                        <div className="bar-track"><div className="bar-fill" style={{ width: `${pct}%`, background: col }} /></div>
                        <div style={{ marginTop: 7, display: 'flex', flexDirection: 'column', gap: 3 }}>
                          {pred.drivers.map((d) => (
                            <div key={d.feature} className="tiny mono" style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span>{d.feature}={d.value}</span>
                              <span style={{ color: d.contribution >= 0 ? '#f87171' : '#34d399' }}>{d.contribution >= 0 ? '+' : ''}{d.contribution}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="card" style={{ borderColor: 'rgba(16,185,129,0.4)' }}>
                <div className="card-head">
                  <h2 className="card-title"><ShieldCheck size={17} color="var(--emerald)" /> Publish Verified Alert</h2>
                  <span className={`chip ${analysis.draftAlert.riskLevel === 'CRITICAL' ? 'crit' : analysis.draftAlert.riskLevel === 'ELEVATED' ? 'warn' : 'ok'}`}>
                    {analysis.draftAlert.riskLevel}
                  </span>
                </div>
                <div className="field">
                  <label>Affected Target Areas</label>
                  <div className="btn-row">
                    {analysis.sectors.map((s) => (
                      <button key={s.id} className={`btn btn-sm ${selectedSectors.includes(s.id) ? 'btn-primary' : ''}`} onClick={() => toggleSector(s.id)}>
                        {s.id} ({Math.round(s.maxProbability * 100)}%)
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label>Alert Message (<span className="mono">{new TextEncoder().encode(editedMsg).length} B</span>)</label>
                  <textarea rows={3} value={editedMsg} onChange={(e) => setEditedMsg(e.target.value)} />
                </div>
                <button
                  className="btn btn-emerald"
                  style={{ width: '100%' }}
                  onClick={() => onApproveAlert(editedMsg.trim() || analysis.draftAlert.wireMessage, selectedSectors)}
                >
                  <CheckCircle2 size={15} /> Approve, Sign &amp; Push Alert
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="card fade-up">
          <div className="card-head">
            <h2 className="card-title"><Cpu size={16} color="var(--cyan)" /> Prediction Model Accuracy &amp; Patterns</h2>
            {canRetrain && (
              <button className="btn btn-sm" onClick={onRetrainMl}>
                <RefreshCw size={13} /> Refresh Model Weights
              </button>
            )}
          </div>
          {!analysis ? (
            <p className="muted">Select any region under All-India Risk to inspect live holdout metrics.</p>
          ) : (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Event Model</th><th>Accuracy</th><th>Precision</th><th>Recall</th><th>F1</th><th>Pattern Inputs</th></tr>
                  </thead>
                  <tbody>
                    {(['FLOOD', 'HEAT', 'AQI', 'WATER'] as HazardKey[]).map((k) => {
                      const m = analysis.modelMetrics.classifiers[k];
                      const patternDesc: Record<HazardKey, string> = {
                        FLOOD: 'precip_mm_hr, 6h rain, soil moisture, humidity, discharge ratio',
                        HEAT: 'temp, humidity, UV index, wind stagnation, temp trend',
                        AQI: 'PM2.5, PM10, wind speed, humidity, PM2.5 slope',
                        WATER: '7d rain deficit, soil moisture, max temp, ET0, humidity'
                      };
                      return (
                        <tr key={k}>
                          <td><strong>{k}</strong></td>
                          <td className="mono">{(m.accuracy * 100).toFixed(1)}%</td>
                          <td className="mono">{(m.precision * 100).toFixed(1)}%</td>
                          <td className="mono">{(m.recall * 100).toFixed(1)}%</td>
                          <td className="mono">{(m.f1 * 100).toFixed(1)}%</td>
                          <td className="tiny">{patternDesc[k]}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="metric-box" style={{ marginTop: 12 }}>
                <strong>24-Hour Air Quality Projection Model:</strong>{' '}
                <span className="mono">RMSE = {analysis.modelMetrics.aqiNext24h.rmse} · R² = {analysis.modelMetrics.aqiNext24h.r2}</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
