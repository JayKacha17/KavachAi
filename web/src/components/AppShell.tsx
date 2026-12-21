import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import {
  Activity,
  LayoutGrid,
  ShieldCheck,
  Radio,
  Menu,
  X,
  Wifi,
  WifiOff,
  RefreshCw,
  PhoneCall,
  Sun,
  Moon,
  Lock,
  Unlock,
  Bell,
  BellRing,
  Download
} from 'lucide-react';
import type { ConnectivityMode } from '../types';
import type { AppNotificationItem } from '../lib/notifications';
import { NotificationPanel } from './NotificationCenter';

interface AppShellProps {
  mode: ConnectivityMode;
  pendingApproval: boolean;
  isCoordinatorAuthed: boolean;
  bleConnected: boolean;
  autoMeshEnabled: boolean;
  alias: string;
  toast: string | null;
  isStandalone: boolean;
  browserNotifPerm: NotificationPermission | 'unsupported';
  notifHistory: AppNotificationItem[];
  onDismissToast: () => void;
  onCycleMode: () => void;
  onOpenInstall: () => void;
  onEnableBrowserNotif: () => void;
  onMarkAllNotifRead: () => void;
  children: ReactNode;
}

export function AppShell({
  mode,
  pendingApproval,
  isCoordinatorAuthed,
  bleConnected,
  autoMeshEnabled,
  alias,
  toast,
  isStandalone,
  browserNotifPerm,
  notifHistory,
  onDismissToast,
  onCycleMode,
  onOpenInstall,
  onEnableBrowserNotif,
  onMarkAllNotifRead,
  children
}: AppShellProps) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kavach_ai_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [notifOpen, setNotifOpen] = useState(false);
  const unreadCount = notifHistory.filter((n) => !n.read).length;

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('kavach_ai_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('kavach_ai_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('kavach_ai_theme', theme);
    } catch {
      // ignore storage issues
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const links = [
    { to: '/', label: 'Dashboard', icon: <LayoutGrid size={16} />, end: true },
    { to: '/alerts', label: 'Alerts & Status', icon: <ShieldCheck size={16} /> },
    {
      to: '/coordinator',
      label: 'Gov India Portal',
      icon: isCoordinatorAuthed ? <Unlock size={16} /> : <Lock size={16} />,
      badge: isCoordinatorAuthed && pendingApproval ? '!' : undefined
    },
    {
      to: '/mesh',
      label: 'Offline Mesh',
      icon: isCoordinatorAuthed ? <Radio size={16} /> : <Lock size={16} />,
      pill: isCoordinatorAuthed ? (bleConnected ? 'BLE' : autoMeshEnabled ? 'AUTO' : undefined) : undefined
    }
  ];

  return (
    <div className="layout">
      <aside className={`sidebar ${open ? 'open' : ''} ${collapsed ? 'collapsed' : ''}`}>
        <div style={{ display: 'flex', justifyContent: collapsed ? 'center' : 'space-between', alignItems: 'center', gap: 6 }}>
          <Link
            to="/"
            className="brand"
            onClick={() => {
              setOpen(false);
              if (collapsed) toggleCollapsed();
            }}
            style={collapsed ? { marginBottom: 14, justifyContent: 'center' } : undefined}
            title={collapsed ? 'Expand sidebar' : 'KavachAI Dashboard'}
          >
            <div className="brand-mark"><Activity size={19} /></div>
            {!collapsed && (
              <div>
                <div className="brand-title">KavachAI</div>
                <div className="brand-sub">Verified Safety &amp; Weather</div>
              </div>
            )}
          </Link>
          {!collapsed && (
            <button
              className="btn btn-sm"
              onClick={() => {
                setOpen(false);
                toggleCollapsed();
              }}
              aria-label="Minimize sidebar"
              title="Minimize sidebar"
              style={{ padding: '5px 7px', marginBottom: 20 }}
            >
              <X size={15} />
            </button>
          )}
        </div>

        {!collapsed && <div className="nav-label">Menu</div>}
        <nav className="side-nav">
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              title={l.label}
              onClick={() => setOpen(false)}
              className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`}
            >
              <span className="side-link-left">{l.icon}{!collapsed && <span>{l.label}</span>}</span>
              {!collapsed && l.badge && <span className="badge-num">{l.badge}</span>}
              {!collapsed && l.pill && <span className="chip ok" style={{ fontSize: 10, padding: '1px 6px' }}>{l.pill}</span>}
            </NavLink>
          ))}
        </nav>

        {!collapsed && (
          <div className="side-card">
            <div className="tiny" style={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Data Status
            </div>
            <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700 }}>
              <ShieldCheck size={14} color={mode === 'ONLINE' ? '#10b981' : '#f59e0b'} />
              <span>{mode === 'ONLINE' ? 'Live Verified Data' : 'Offline Cached Data'}</span>
            </div>
            <div className="tiny" style={{ marginTop: 3 }}>
              Only approved, verified alerts are displayed.
            </div>
            <div style={{ height: 1, background: 'var(--border)', margin: '9px 0' }} />
            <div className="tiny mono" style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Device</span><span>{alias}</span>
            </div>
          </div>
        )}
      </aside>
      {open && <div className="backdrop" onClick={() => setOpen(false)} />}

      <div className="main-col">
        <header className="topbar">
          <div className="btn-row">
            <button className="btn btn-sm mobile-only" onClick={() => setOpen(true)}><Menu size={16} /></button>
            <span className="tiny" style={{ color: 'var(--text-soft)' }}>Live Weather Forecasts &amp; Verified Alerts</span>
          </div>
          <div className="btn-row">
            {!isStandalone && (
              <button
                className="btn btn-sm"
                onClick={onOpenInstall}
                title="Install KavachAI as a standalone web application"
              >
                <Download size={13} color="var(--cyan)" />
                <span>Web App</span>
              </button>
            )}

            <div style={{ position: 'relative' }}>
              <button
                className="btn btn-sm theme-toggle"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Open notifications"
                title="Notifications & browser alerts"
              >
                {browserNotifPerm === 'granted' ? (
                  <BellRing size={13} color="var(--emerald)" />
                ) : (
                  <Bell size={13} />
                )}
                <span>{browserNotifPerm === 'granted' ? 'Alerts On' : 'Alerts'}</span>
                {unreadCount > 0 && <span className="bell-badge">{unreadCount}</span>}
              </button>
              {notifOpen && (
                <NotificationPanel
                  history={notifHistory}
                  browserPerm={browserNotifPerm}
                  onEnableBrowser={onEnableBrowserNotif}
                  onMarkAllRead={onMarkAllNotifRead}
                  onClose={() => setNotifOpen(false)}
                />
              )}
            </div>

            <button
              className="btn btn-sm theme-toggle"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun size={13} color="#fbbf24" /> : <Moon size={13} color="#0284c7" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <span className="chip ok">
              <ShieldCheck size={11} /> Verified Only
            </span>
            <button
              className={`chip ${mode === 'ONLINE' ? 'ok' : mode === 'LOW_SIGNAL' ? 'warn' : 'crit'}`}
              style={{ cursor: 'pointer' }}
              onClick={onCycleMode}
            >
              {mode === 'ONLINE' ? <Wifi size={11} /> : <WifiOff size={11} />}
              {mode}
              <RefreshCw size={10} />
            </button>
          </div>
        </header>

        <div className="container">
          {mode === 'BLACKOUT' && (
            <div className="banner blackout fade-up">
              <span><strong>Offline Mode:</strong> Showing last saved forecast and verified alerts. Offline mesh, Wi-Fi Hub &amp; QR remain available.</span>
            </div>
          )}
          {toast && (
            <div className="banner fade-up">
              <span>{toast}</span>
              <button className="btn btn-sm" onClick={onDismissToast}>Dismiss</button>
            </div>
          )}
          <main>{children}</main>

          <footer className="emergency-footer" aria-label="Emergency helpline numbers">
            <div className="emergency-footer-head">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 13.5 }}>
                <PhoneCall size={15} color="#f87171" /> Emergency Helplines (India · Toll-Free, Works Offline)
              </div>
              <span className="tiny">Tap any number on mobile to dial directly</span>
            </div>
            <div className="helpline-grid">
              {[
                { num: '112', label: 'National Emergency' },
                { num: '1078', label: 'NDMA Disaster' },
                { num: '1070', label: 'State EOC' },
                { num: '1077', label: 'District EOC' },
                { num: '100', label: 'Police' },
                { num: '101', label: 'Fire Brigade' },
                { num: '108', label: 'Ambulance' },
                { num: '181', label: 'Women Helpline' },
                { num: '1098', label: 'Child Helpline' }
              ].map((h) => (
                <a key={h.num} href={`tel:${h.num}`} className="helpline-pill">
                  <span className="helpline-num mono">{h.num}</span>
                  <span className="helpline-lbl">{h.label}</span>
                </a>
              ))}
            </div>
            <div className="footer-meta">
              <span>KavachAI · Alert-First Safety, SACHET (NDMA) &amp; All-India Gov Portal</span>
              <span>Ed25519 Signed · Mobile Web App</span>
            </div>
          </footer>
        </div>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {links.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.end}
            className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}
          >
            {l.icon}
            <span>{l.label.replace(' Portal', '').replace(' & Status', '')}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
