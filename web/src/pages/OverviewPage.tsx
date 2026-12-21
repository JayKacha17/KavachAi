import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Landmark,
  Radio,
  ArrowRight,
  MapPin
} from 'lucide-react';
import type { AnalysisResult, GeoLocation, MeshPacket } from '../types';
import { LocationPicker } from '../components/LocationPicker';

interface OverviewPageProps {
  location: GeoLocation | null;
  analysis: AnalysisResult | null;
  packets: MeshPacket[];
  analyzing: boolean;
  locError: string | null;
  onUseGps: () => void;
  onSelectLocation: (loc: GeoLocation) => void;
  onRefresh: () => void;
}

export function OverviewPage({
  location,
  analysis,
  packets,
  analyzing,
  locError,
  onUseGps,
  onSelectLocation,
  onRefresh
}: OverviewPageProps) {
  const verified = packets.filter((p) => p.type === 'ALERT' && p.status === 'VERIFIED').length;

  return (
    <div className="stack-lg">
      <section className="hero fade-up">
        <div className="btn-row">
          <span className="chip ok"><ShieldCheck size={11} /> Verified Information Only</span>
          <span className="chip cyan">Live Weather &amp; Air Quality</span>
        </div>
        <h1>Simple Forecasts. Verified Alerts. Offline Ready.</h1>
        <p>
          Choose any location to view live weather, air quality, surrounding area risk levels, and coordinator-verified emergency alerts—designed to stay clear and readable even when networks fail.
        </p>
        <div className="btn-row" style={{ marginTop: 14 }}>
          <Link to="/public" className="btn btn-primary"><ShieldCheck size={14} /> Safety &amp; Forecast</Link>
          <Link to="/coordinator" className="btn"><Landmark size={14} /> Approval Gate</Link>
          <Link to="/mesh" className="btn"><Radio size={14} /> Offline Mesh</Link>
        </div>
      </section>

      <LocationPicker
        location={location}
        analyzing={analyzing}
        error={locError}
        onUseGps={onUseGps}
        onSelectLocation={onSelectLocation}
        onRefresh={onRefresh}
      />

      {!analysis ? (
        <div className="empty fade-up">
          <MapPin size={26} color="#22d3ee" style={{ marginBottom: 8 }} />
          <div style={{ fontWeight: 700, fontSize: 15 }}>Select a Location to Get Started</div>
          <p className="muted" style={{ maxWidth: 460, margin: '6px auto 0' }}>
            Click <strong>Use My GPS</strong> or search any city or town above to load live weather and verified safety information.
          </p>
        </div>
      ) : (
        <>
          <div className="grid-4 fade-up">
            <div className="metric-box card">
              <div className="metric-lbl">Current Temperature</div>
              <div className="metric-val" style={{ color: '#fbbf24' }}>{analysis.current.tempC}°C</div>
              <div className="tiny">Feels like {analysis.current.heatIndexC}°C</div>
            </div>
            <div className="metric-box card">
              <div className="metric-lbl">Air Quality (US AQI)</div>
              <div className="metric-val" style={{ color: '#a78bfa' }}>{analysis.current.usAqi}</div>
              <div className="tiny">24h outlook: {Math.round(analysis.current.predictedAqi24h)}</div>
            </div>
            <div className="metric-box card">
              <div className="metric-lbl">Flagged Nearby Areas</div>
              <div className="metric-val" style={{ color: '#22d3ee' }}>
                {analysis.recommendedTransferRegions.length}/5
              </div>
              <div className="tiny">{analysis.recommendedTransferRegions.join(', ') || 'All areas low risk'}</div>
            </div>
            <div className="metric-box card">
              <div className="metric-lbl">Verified Alerts</div>
              <div className="metric-val" style={{ color: '#10b981' }}>{verified}</div>
              <div className="tiny">{verified === 0 ? 'All clear' : 'Approved & signed'}</div>
            </div>
          </div>

          <div className="grid-3 fade-up">
            <Link to="/public" className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
              <div className="card-head">
                <span className="card-title"><ShieldCheck size={16} color="#10b981" /> Safety &amp; Forecast</span>
                <ArrowRight size={14} color="#22d3ee" />
              </div>
              <div className="muted">Simple live weather, 7-day forecast, nearby area status &amp; verified alerts.</div>
            </Link>
            <Link to="/coordinator" className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
              <div className="card-head">
                <span className="card-title"><Landmark size={16} color="#f59e0b" /> Approval Gate</span>
                <ArrowRight size={14} color="#22d3ee" />
              </div>
              <div className="muted">Review predicted alerts, approve target areas &amp; publish verified broadcasts.</div>
            </Link>
            <Link to="/mesh" className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
              <div className="card-head">
                <span className="card-title"><Radio size={16} color="#22d3ee" /> Offline Mesh</span>
                <ArrowRight size={14} color="#22d3ee" />
              </div>
              <div className="muted">Relay verified alerts over BLE node mesh, local Wi-Fi hub, QR, or SMS.</div>
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
