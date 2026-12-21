import type { GeoLocation } from '../types';

export interface GeocodingMatch {
  lat: number;
  lon: number;
  label: string;
  country?: string;
}

export function decodeWmo(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly Cloudy';
  if (code === 3) return 'Overcast';
  if (code <= 48) return 'Haze / Fog';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Heavy Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Variable';
}

export async function searchLocations(query: string): Promise<GeocodingMatch[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    results?: Array<{ name: string; admin1?: string; country?: string; latitude: number; longitude: number }>;
  };
  return (data.results ?? []).map((r) => ({
    lat: Math.round(r.latitude * 1000) / 1000,
    lon: Math.round(r.longitude * 1000) / 1000,
    label: [r.name, r.admin1].filter(Boolean).join(', '),
    country: r.country
  }));
}

export async function reverseGeocode(lat: number, lon: number): Promise<string> {
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=11`,
      { signal: ctrl.signal }
    );
    window.clearTimeout(timer);
    if (!res.ok) return `${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E`;
    const data = (await res.json()) as {
      address?: { suburb?: string; city?: string; town?: string; state_district?: string; state?: string };
    };
    const a = data.address;
    const label = [a?.suburb, a?.city ?? a?.town ?? a?.state_district, a?.state].filter(Boolean).slice(0, 2).join(', ');
    return label || `${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E`;
  } catch {
    return `${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E`;
  }
}

export function requestGpsLocation(): Promise<GeoLocation> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Geolocation unavailable in this browser. Search any city above instead.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Math.round(pos.coords.latitude * 1000) / 1000;
        const lon = Math.round(pos.coords.longitude * 1000) / 1000;
        const label = await reverseGeocode(lat, lon);
        resolve({ lat, lon, label, source: 'GPS', updatedAt: Date.now() });
      },
      (err) => {
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? 'Location permission denied. Use the city search box to analyze any location.'
              : 'Could not acquire GPS fix. Use the city search box instead.'
          )
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  });
}
