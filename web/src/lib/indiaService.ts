import type { IndiaOverviewBundle } from '../types';
import { PYTHON_ML_API } from './mlEngine';

const INDIA_CACHE_KEY = 'kavach_ai_india_overview_v1';

export function loadCachedIndiaOverview(): IndiaOverviewBundle | null {
  try {
    const raw = localStorage.getItem(INDIA_CACHE_KEY);
    return raw ? (JSON.parse(raw) as IndiaOverviewBundle) : null;
  } catch {
    return null;
  }
}

export async function fetchIndiaOverview(): Promise<IndiaOverviewBundle | null> {
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 9000);
    const res = await fetch(`${PYTHON_ML_API}/india/overview`, { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (!res.ok) return loadCachedIndiaOverview();
    const data = (await res.json()) as IndiaOverviewBundle;
    try {
      localStorage.setItem(INDIA_CACHE_KEY, JSON.stringify(data));
    } catch {
      // ignore storage errors
    }
    return data;
  } catch {
    return loadCachedIndiaOverview();
  }
}
