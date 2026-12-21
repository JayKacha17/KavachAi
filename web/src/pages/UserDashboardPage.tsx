import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, Landmark, Radio, ArrowRight, Lock, MapPin } from 'lucide-react';
import type { AnalysisResult, MeshPacket } from '../types';

const AreaRiskMap = lazy(() => import('../components/AreaRiskMap').then((m) => ({ default: m.AreaRiskMap })));

interface UserDashboardPageProps {
  isCoordinatorAuthed: boolean;
  analysis: AnalysisResult | null;
  packets: MeshPacket[];
}

const DESTINATIONS = [
  {
    to: '/alerts',
    title: 'Alerts & Climate Status',
    description: 'Check active nearby alerts, safe-zone directions, 7-day climate forecast, and sky events.',
    icon: ShieldAlert,
    accent: 'var(--emerald)',
    action: 'Open Alerts',
    locked: false
  },
  {
    to: '/coordinator',
    title: 'All-India Gov Portal',
    description: 'Restricted coordinator area for nationwide risk probabilities, patterns, and alert approval.',
    icon: Landmark,
    accent: 'var(--amber)',
    action: 'Coordinator Login',
    locked: true
  },
  {
    to: '/mesh',
    title: 'Offline Mesh',
    description: 'Restricted coordinator tools for automated offline relay, BLE nodes, Wi-Fi hub sync, and QR transfer.',
    icon: Radio,
    accent: 'var(--cyan)',
    action: 'Coordinator Login',
    locked: true
  }
] as const;

export function UserDashboardPage({ isCoordinatorAuthed, analysis, packets }: UserDashboardPageProps) {
  return (
    <div className="stack-lg fade-up" style={{ maxWidth: 960, margin: '12px auto 0' }}>
      <div style={{ textAlign: 'center', marginBottom: 4 }}>
        <h1 className="page-title" style={{ fontSize: 'clamp(24px, 3.2vw, 32px)' }}>
          KavachAI Dashboard
        </h1>
        <p className="subtitle" style={{ fontSize: 14 }}>
          Choose a page to continue or inspect live predicted area alerts on the map.
        </p>
      </div>

      <div className="dashboard-grid">
        {DESTINATIONS.map((item) => {
          const Icon = item.icon;
          const showLock = item.locked && !isCoordinatorAuthed;
          return (
            <Link
              key={item.to}
              to={item.to}
              className="dashboard-tile"
              style={{ ['--tile-accent' as string]: item.accent }}
            >
              <div className="dashboard-tile-top">
                <div className="dashboard-icon" style={{ color: item.accent }}>
                  <Icon size={22} />
                </div>
                {showLock && (
                  <span className="chip warn" style={{ fontSize: 10 }}>
                    <Lock size={10} /> Protected
                  </span>
                )}
              </div>
              <h2 className="dashboard-tile-title">{item.title}</h2>
              <p className="dashboard-tile-desc">{item.description}</p>
              <div className="dashboard-tile-cta" style={{ color: item.accent }}>
                <span>{item.locked && isCoordinatorAuthed ? 'Open Portal' : item.action}</span>
                <ArrowRight size={15} />
              </div>
            </Link>
          );
        })}
      </div>

      {/* Live Predicted Area & Alert Map Division */}
      <div className="card fade-up">
        <div className="card-head">
          <div>
            <h2 className="card-title"><MapPin size={17} /> Predicted Area &amp; Alert Map</h2>
            <div className="tiny">
              {analysis
                ? `${analysis.location.label} — tap any sector circle for predicted hazard %, AQI, rain & active alerts`
                : 'Select a location under Alerts & Climate Status to display live predicted sectors on the map'}
            </div>
          </div>
          <div className="btn-row" style={{ gap: 6 }}>
            <span className="chip ok" style={{ fontSize: 10 }}>LOW</span>
            <span className="chip warn" style={{ fontSize: 10 }}>ELEVATED</span>
            <span className="chip crit" style={{ fontSize: 10 }}>CRITICAL</span>
          </div>
        </div>

        {analysis ? (
          <Suspense fallback={<div className="empty" style={{ padding: 24 }}>Loading map…</div>}>
            <AreaRiskMap analysis={analysis} packets={packets} />
          </Suspense>
        ) : (
          <div className="empty" style={{ padding: 24 }}>
            <MapPin size={22} style={{ marginBottom: 6 }} />
            <div style={{ fontWeight: 700, fontSize: 14 }}>No Location Selected Yet</div>
            <p className="muted" style={{ margin: '4px 0 12px' }}>
              Open Alerts &amp; Climate Status to allow GPS or search any city, and the map will populate automatically.
            </p>
            <Link to="/alerts" className="btn btn-primary btn-sm">
              Open Alerts &amp; Pick Location <ArrowRight size={13} />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
