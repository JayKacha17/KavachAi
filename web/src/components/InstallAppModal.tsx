import { Download, Smartphone, X, CheckCircle2 } from 'lucide-react';

interface InstallAppModalProps {
  canPromptNative: boolean;
  isStandalone: boolean;
  onTriggerInstall: () => void;
  onClose: () => void;
}

export function InstallAppModal({
  canPromptNative,
  isStandalone,
  onTriggerInstall,
  onClose
}: InstallAppModalProps) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ textAlign: 'left', maxWidth: 440 }}>
        <div className="card-head" style={{ marginBottom: 8 }}>
          <h3 className="card-title">
            <Smartphone size={17} color="var(--cyan)" /> Install KavachAI Web App
          </h3>
          <button className="btn btn-sm" onClick={onClose} aria-label="Close install dialog">
            <X size={14} />
          </button>
        </div>

        {isStandalone ? (
          <div className="metric-box" style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <CheckCircle2 size={18} color="var(--emerald)" />
            <div style={{ fontSize: 13 }}>KavachAI is already running as an installed Web Application.</div>
          </div>
        ) : (
          <>
            <p className="muted" style={{ marginTop: 0 }}>
              Install KavachAI directly from your browser as a standalone desktop or mobile app—no app store needed, launches full-screen, and stays available offline.
            </p>

            {canPromptNative ? (
              <button
                className="btn btn-primary"
                style={{ width: '100%', marginBottom: 12 }}
                onClick={() => {
                  onTriggerInstall();
                  onClose();
                }}
              >
                <Download size={15} /> Install Web Application Now
              </button>
            ) : (
              <div className="metric-box" style={{ marginBottom: 12 }}>
                <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 6 }}>How to install from your browser:</div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--text-soft)', lineHeight: 1.6 }}>
                  <li><strong>Chrome / Edge (Desktop):</strong> Click the install icon in the address bar or menu → <em>Install KavachAI</em>.</li>
                  <li><strong>Chrome (Android):</strong> Tap ⋮ → <em>Add to Home screen</em> / <em>Install app</em>.</li>
                  <li><strong>Safari (iPhone / iPad):</strong> Tap Share → <em>Add to Home Screen</em>.</li>
                </ul>
              </div>
            )}

            <div className="tiny">
              Works alongside Browser Notifications and offline caching once installed.
            </div>
          </>
        )}
      </div>
    </div>
  );
}
