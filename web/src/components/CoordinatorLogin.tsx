import { useState, type FormEvent } from 'react';
import { Lock, Eye, EyeOff, ShieldCheck, AlertCircle } from 'lucide-react';
import { loginCoordinator, type CoordinatorSession } from '../lib/auth';

interface CoordinatorLoginProps {
  onSuccess: (session: CoordinatorSession) => void;
}

export function CoordinatorLogin({ onSuccess }: CoordinatorLoginProps) {
  const [coordId, setCoordId] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await loginCoordinator(coordId, password);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setPassword('');
      onSuccess(res.session);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="stack-lg fade-up" style={{ maxWidth: 440, margin: '36px auto' }}>
      <div className="card" style={{ padding: 24, borderColor: 'rgba(245, 158, 11, 0.38)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <div className="brand-mark" style={{ color: '#f59e0b', borderColor: 'rgba(245,158,11,0.4)' }}>
            <Lock size={19} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>Approval Gate Locked</h1>
            <div className="tiny">Authorized coordinator sign-in required</div>
          </div>
        </div>

        <p className="muted" style={{ marginTop: 4, marginBottom: 16 }}>
          Only verified coordinators can approve and sign emergency alerts. Regular users can continue viewing live forecasts and verified alerts under <strong>Alerts &amp; Status</strong>.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="field">
            <label htmlFor="coord-id">Coordinator ID</label>
            <input
              id="coord-id"
              type="text"
              autoComplete="username"
              placeholder="Enter authorized Coordinator ID"
              value={coordId}
              onChange={(e) => setCoordId(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="coord-pw">Password</label>
            <div style={{ position: 'relative' }}>
              <input
                id="coord-pw"
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                style={{ paddingRight: 38 }}
              />
              <button
                type="button"
                aria-label={showPw ? 'Hide password' : 'Show password'}
                onClick={() => setShowPw((v) => !v)}
                style={{
                  position: 'absolute',
                  right: 8,
                  top: 7,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--muted)',
                  cursor: 'pointer',
                  padding: 3
                }}
              >
                {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {error && (
            <div
              className="metric-box"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                padding: '8px 10px',
                marginBottom: 12,
                borderColor: 'rgba(239,68,68,0.45)',
                color: 'var(--red)',
                fontSize: 12
              }}
            >
              <AlertCircle size={14} /> <span>{error}</span>
            </div>
          )}

          <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={submitting}>
            <ShieldCheck size={15} /> {submitting ? 'Verifying…' : 'Sign In to Approval Gate'}
          </button>
        </form>

        <div className="tiny" style={{ marginTop: 12, textAlign: 'center' }}>
          Sessions expire automatically after 2 hours or when this tab closes.
        </div>
      </div>
    </div>
  );
}
