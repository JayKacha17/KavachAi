import { X, ShieldCheck, AlertTriangle, Info, Bell } from 'lucide-react';
import type { AppNotificationItem } from '../lib/notifications';

interface InstantAlertsStackProps {
  items: AppNotificationItem[];
  onDismiss: (id: string) => void;
}

export function InstantAlertsStack({ items, onDismiss }: InstantAlertsStackProps) {
  if (items.length === 0) return null;
  return (
    <div className="instant-stack" aria-live="polite" aria-label="Instant alerts">
      {items.slice(0, 3).map((item) => {
        const icon =
          item.severity === 'verified' ? <ShieldCheck size={16} color="var(--emerald)" /> :
          item.severity === 'critical' ? <AlertTriangle size={16} color="var(--red)" /> :
          item.severity === 'warn' ? <AlertTriangle size={16} color="var(--amber)" /> :
          <Info size={16} color="var(--cyan)" />;
        return (
          <div key={item.id} className={`instant-toast sev-${item.severity}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 13 }}>
                {icon}
                <span>{item.title}</span>
              </div>
              <button
                className="instant-close"
                onClick={() => onDismiss(item.id)}
                aria-label="Dismiss notification"
              >
                <X size={13} />
              </button>
            </div>
            <div className="tiny" style={{ color: 'var(--text-soft)', marginTop: 4 }}>{item.body}</div>
            <div className="tiny mono" style={{ marginTop: 5, display: 'flex', justifyContent: 'space-between' }}>
              <span>{item.source}</span>
              <span>{new Date(item.ts).toLocaleTimeString()}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface NotificationDrawerProps {
  history: AppNotificationItem[];
  browserPerm: NotificationPermission | 'unsupported';
  onEnableBrowser: () => void;
  onMarkAllRead: () => void;
  onClose: () => void;
}

export function NotificationPanel({
  history,
  browserPerm,
  onEnableBrowser,
  onMarkAllRead,
  onClose
}: NotificationDrawerProps) {
  return (
    <div className="notif-popover" role="dialog" aria-label="Notifications">
      <div className="card-head" style={{ marginBottom: 8 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13.5 }}>
          <Bell size={14} color="var(--cyan)" /> Alerts &amp; Notifications
        </span>
        <div className="btn-row" style={{ gap: 5 }}>
          {history.length > 0 && (
            <button className="btn btn-sm" style={{ padding: '2px 7px', fontSize: 10.5 }} onClick={onMarkAllRead}>
              Clear unread
            </button>
          )}
          <button className="btn btn-sm" style={{ padding: '2px 6px' }} onClick={onClose} aria-label="Close notifications">
            <X size={12} />
          </button>
        </div>
      </div>

      <div className="metric-box" style={{ padding: 9, marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div className="tiny">
          <strong>Browser Alerts:</strong>{' '}
          {browserPerm === 'granted'
            ? 'Enabled'
            : browserPerm === 'denied'
              ? 'Blocked in browser settings'
              : browserPerm === 'unsupported'
                ? 'Not supported here'
                : 'Not enabled yet'}
        </div>
        {browserPerm === 'default' && (
          <button className="btn btn-primary btn-sm" style={{ padding: '3px 8px', fontSize: 11 }} onClick={onEnableBrowser}>
            Allow
          </button>
        )}
      </div>

      {history.length === 0 ? (
        <div className="tiny muted" style={{ padding: '12px 0', textAlign: 'center' }}>
          No notifications yet. Instant alerts appear here automatically.
        </div>
      ) : (
        <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 7 }}>
          {history.slice(0, 12).map((h) => (
            <div
              key={h.id}
              className="metric-box"
              style={{
                padding: 9,
                borderLeft: `3px solid ${
                  h.severity === 'verified' ? 'var(--emerald)' :
                  h.severity === 'critical' ? 'var(--red)' :
                  h.severity === 'warn' ? 'var(--amber)' : 'var(--cyan)'
                }`,
                opacity: h.read ? 0.78 : 1
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 12 }}>{h.title}</div>
              <div className="tiny" style={{ color: 'var(--text-soft)', marginTop: 2 }}>{h.body}</div>
              <div className="tiny mono" style={{ marginTop: 3 }}>
                {h.source} · {new Date(h.ts).toLocaleTimeString()}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
