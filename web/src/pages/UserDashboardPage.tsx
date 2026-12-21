import { Link } from 'react-router-dom';
import { ShieldAlert, Landmark, Radio, ArrowRight, Lock } from 'lucide-react';

interface UserDashboardPageProps {
  isCoordinatorAuthed: boolean;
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

export function UserDashboardPage({ isCoordinatorAuthed }: UserDashboardPageProps) {
  return (
    <div className="stack-lg fade-up" style={{ maxWidth: 920, margin: '18px auto 0' }}>
      <div style={{ textAlign: 'center', marginBottom: 4 }}>
        <h1 className="page-title" style={{ fontSize: 'clamp(24px, 3.2vw, 32px)' }}>
          KavachAI Dashboard
        </h1>
        <p className="subtitle" style={{ fontSize: 14 }}>
          Choose a page to continue.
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
    </div>
  );
}
