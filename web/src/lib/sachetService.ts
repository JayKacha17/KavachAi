import type { SachetAlert, SachetFeedBundle } from '../types';
import { PYTHON_ML_API } from './mlEngine';

const SACHET_CACHE_KEY = 'kavach_ai_sachet_cache_v1';
const DIRECT_SACHET_URL = 'https://sachet.ndma.gov.in/cap_public_website/FetchAllAlertDetails';

export function loadCachedSachet(): SachetFeedBundle | null {
  try {
    const raw = localStorage.getItem(SACHET_CACHE_KEY);
    return raw ? (JSON.parse(raw) as SachetFeedBundle) : null;
  } catch {
    return null;
  }
}

function saveCachedSachet(bundle: SachetFeedBundle): void {
  try {
    localStorage.setItem(SACHET_CACHE_KEY, JSON.stringify(bundle));
  } catch {
    // ignore storage limits
  }
}

export async function fetchSachetAlerts(lat?: number, lon?: number): Promise<SachetFeedBundle> {
  // 1. Primary: CORS-free local collector endpoint
  const query = lat != null && lon != null ? `?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}` : '';
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${PYTHON_ML_API}/sachet${query}`, { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as SachetFeedBundle;
      if (data.alerts) {
        saveCachedSachet(data);
        return data;
      }
    }
  } catch {
    // Try direct public endpoint fallback below
  }

  // 2. Direct browser fetch fallback (works if CORS allows)
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(DIRECT_SACHET_URL, { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (res.ok) {
      const raw = (await res.json()) as Array<Record<string, unknown>>;
      const alerts: SachetAlert[] = raw.map((item, idx) => ({
        id: String(item.identifier ?? idx),
        eventType: String(item.disaster_type ?? 'Weather Event'),
        severity: String(item.severity ?? 'WATCH').toUpperCase(),
        area: String(item.area_description ?? 'India'),
        message: String(item.warning_message ?? ''),
        startTime: String(item.effective_start_time ?? ''),
        endTime: String(item.effective_end_time ?? ''),
        source: String(item.alert_source ?? 'NDMA SACHET'),
        lat: null,
        lon: null
      }));
      const bundle: SachetFeedBundle = {
        ok: alerts.length > 0,
        source: 'NDMA SACHET (sachet.ndma.gov.in)',
        fetchedAt: Date.now(),
        count: alerts.length,
        alerts
      };
      saveCachedSachet(bundle);
      return bundle;
    }
  } catch {
    // Fall back to cache
  }

  return (
    loadCachedSachet() ?? {
      ok: false,
      source: 'NDMA SACHET (sachet.ndma.gov.in)',
      fetchedAt: Date.now(),
      count: 0,
      alerts: []
    }
  );
}
