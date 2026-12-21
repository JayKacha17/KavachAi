import { useState } from 'react';
import { MapPin, Search, RefreshCw } from 'lucide-react';
import type { GeoLocation } from '../types';
import { searchLocations, type GeocodingMatch } from '../lib/locationService';

interface LocationPickerProps {
  location: GeoLocation | null;
  analyzing: boolean;
  error: string | null;
  onUseGps: () => void;
  onSelectLocation: (loc: GeoLocation) => void;
  onRefresh: () => void;
}

export function LocationPicker({
  location,
  analyzing,
  error,
  onUseGps,
  onSelectLocation,
  onRefresh
}: LocationPickerProps) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<GeocodingMatch[]>([]);
  const [searching, setSearching] = useState(false);

  const handleSearch = async (value: string) => {
    setQuery(value);
    if (value.trim().length < 2) {
      setMatches([]);
      return;
    }
    setSearching(true);
    try {
      setMatches(await searchLocations(value));
    } catch {
      setMatches([]);
    } finally {
      setSearching(false);
    }
  };

  const pickMatch = (m: GeocodingMatch) => {
    setQuery('');
    setMatches([]);
    onSelectLocation({
      lat: m.lat,
      lon: m.lon,
      label: m.label,
      country: m.country,
      source: 'SEARCH',
      updatedAt: Date.now()
    });
  };

  return (
    <div className="card fade-up" style={{ borderColor: location ? 'rgba(16,185,129,0.32)' : 'rgba(34,211,238,0.4)' }}>
      <div className="btn-row" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <MapPin size={17} color={location ? '#10b981' : '#22d3ee'} />
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>
              {location ? location.label : 'Select Any Location to Start Live AI Prediction'}
            </div>
            <div className="tiny">
              {location
                ? `${location.source} · ${location.lat.toFixed(3)}°N, ${location.lon.toFixed(3)}°E · Sweeps 5 surrounding sectors dynamically`
                : 'No pre-defined region locked — allow GPS or search any city, town, or district worldwide.'}
            </div>
          </div>
        </div>

        <div className="btn-row" style={{ flex: 1, justifyContent: 'flex-end', minWidth: 260 }}>
          <div className="search-wrap" style={{ maxWidth: 280 }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: '#64748b' }} />
              <input
                type="text"
                placeholder="Search any city or town…"
                value={query}
                onChange={(e) => void handleSearch(e.target.value)}
                style={{
                  width: '100%',
                  background: 'var(--surface-input)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 10,
                  padding: '7px 10px 7px 31px',
                  fontSize: 12.5
                }}
              />
            </div>
            {matches.length > 0 && (
              <div className="search-results">
                {matches.map((m) => (
                  <button key={`${m.lat}-${m.lon}`} className="search-item" onClick={() => pickMatch(m)}>
                    <span><strong>{m.label}</strong></span>
                    <span className="tiny">{m.country}</span>
                  </button>
                ))}
              </div>
            )}
            {searching && <div className="tiny" style={{ position: 'absolute', marginTop: 2 }}>Searching…</div>}
          </div>

          <button className="btn btn-primary btn-sm" onClick={onUseGps} disabled={analyzing}>
            <MapPin size={13} /> {analyzing ? 'Analyzing…' : 'Use My GPS'}
          </button>
          {location && (
            <button className="btn btn-sm" onClick={onRefresh} disabled={analyzing}>
              <RefreshCw size={13} /> Refresh
            </button>
          )}
        </div>
      </div>
      {error && <div className="tiny" style={{ color: '#fbbf24', marginTop: 8 }}>{error}</div>}
    </div>
  );
}
