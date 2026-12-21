import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import { PYTHON_ML_API } from './mlEngine';

const SESSION_KEY = 'kavach_ai_coord_session_v1';
const FAIL_COUNT_KEY = 'kavach_ai_login_fails_v1';
const LOCK_UNTIL_KEY = 'kavach_ai_login_lock_v1';

// Salted PBKDF2-SHA256 digest used ONLY for offline fallback when the backend is unreachable.
// Never stores plaintext passwords inside the frontend bundle.
const OFFLINE_ID = 'admin';
const OFFLINE_SALT = 'kavach_ai_salt_v1_2026';
const OFFLINE_PASS_HASH = '4bf59e3714746fd206a8ae47fa97b138aa4dcd075b3a0675ca75753d3fba1260';

export interface CoordinatorSession {
  userId: string;
  token: string;
  expiresAt: number;
  offlineFallback: boolean;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function loadStoredSession(): CoordinatorSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const sess = JSON.parse(raw) as CoordinatorSession;
    if (!sess.token || Date.now() > sess.expiresAt) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return sess;
  } catch {
    return null;
  }
}

function saveSession(sess: CoordinatorSession): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(sess));
  } catch {
    // ignore storage errors
  }
}

export function getLockRemainingSec(): number {
  try {
    const until = Number(sessionStorage.getItem(LOCK_UNTIL_KEY) ?? '0');
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
  } catch {
    return 0;
  }
}

function recordFailure(): number {
  try {
    const fails = Number(sessionStorage.getItem(FAIL_COUNT_KEY) ?? '0') + 1;
    sessionStorage.setItem(FAIL_COUNT_KEY, String(fails));
    if (fails >= 5) {
      sessionStorage.setItem(LOCK_UNTIL_KEY, String(Date.now() + 60_000));
      sessionStorage.setItem(FAIL_COUNT_KEY, '0');
      return 60;
    }
  } catch {
    // ignore
  }
  return 0;
}

function clearFailures(): void {
  try {
    sessionStorage.removeItem(FAIL_COUNT_KEY);
    sessionStorage.removeItem(LOCK_UNTIL_KEY);
  } catch {
    // ignore
  }
}

export async function loginCoordinator(
  id: string,
  password: string
): Promise<{ ok: true; session: CoordinatorSession } | { ok: false; error: string }> {
  const lockedSec = getLockRemainingSec();
  if (lockedSec > 0) {
    return { ok: false, error: `Too many failed attempts. Try again in ${lockedSec}s.` };
  }

  const trimmedId = id.trim();
  if (!trimmedId || !password) {
    return { ok: false, error: 'Enter both Coordinator ID and password.' };
  }

  // 1. Primary: server-verified login session
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(`${PYTHON_ML_API}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({ id: trimmedId, password })
    });
    window.clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as { token: string; userId: string; expiresAt: number };
      clearFailures();
      const session: CoordinatorSession = {
        userId: data.userId,
        token: data.token,
        expiresAt: data.expiresAt,
        offlineFallback: false
      };
      saveSession(session);
      return { ok: true, session };
    }
    if (res.status === 401 || res.status === 429) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: err.error ?? 'Invalid Coordinator ID or password.' };
    }
  } catch {
    // Backend unreachable — fall back to offline salted PBKDF2-SHA256 verification
  }

  // 2. Offline fallback: PBKDF2-HMAC-SHA256 salted verification
  const derived = bytesToHex(pbkdf2(sha256, password, OFFLINE_SALT, { c: 100000, dkLen: 32 }));
  if (trimmedId !== OFFLINE_ID || derived !== OFFLINE_PASS_HASH) {
    const lock = recordFailure();
    return {
      ok: false,
      error: lock > 0
        ? `Too many failed attempts. Locked for ${lock}s.`
        : 'Invalid Coordinator ID or password.'
    };
  }

  clearFailures();
  const offlineToken = `offline_${bytesToHex(crypto.getRandomValues(new Uint8Array(16)))}`;
  const session: CoordinatorSession = {
    userId: trimmedId,
    token: offlineToken,
    expiresAt: Date.now() + 2 * 60 * 60 * 1000,
    offlineFallback: true
  };
  saveSession(session);
  return { ok: true, session };
}

export async function logoutCoordinator(session: CoordinatorSession | null): Promise<void> {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
  if (session && !session.offlineFallback) {
    try {
      await fetch(`${PYTHON_ML_API}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` }
      });
    } catch {
      // ignore if offline
    }
  }
}
