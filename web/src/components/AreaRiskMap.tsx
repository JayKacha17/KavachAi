import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { AnalysisResult, MeshPacket } from '../types';

interface AreaRiskMapProps {
  analysis: AnalysisResult;
  packets: MeshPacket[];
}

export function AreaRiskMap({ analysis, packets }: AreaRiskMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [analysis.location.lat, analysis.location.lon],
      zoom: 10,
      zoomControl: true
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18
    }).addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    map.setView([analysis.location.lat, analysis.location.lon], 10);

    const verifiedAlerts = packets.filter((p) => p.type === 'ALERT' && p.status === 'VERIFIED');

    analysis.sectors.forEach((s) => {
      const color =
        s.riskLevel === 'CRITICAL'
          ? '#ef4444'
          : s.riskLevel === 'ELEVATED'
            ? '#f59e0b'
            : '#10b981';

      const matchingAlert = verifiedAlerts.find((a) => a.sectors.includes(s.id));

      const circle = L.circle([s.lat, s.lon], {
        radius: 5200,
        color: '#000000',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.32
      });

      const marker = L.circleMarker([s.lat, s.lon], {
        radius: 8,
        color: '#000000',
        weight: 2,
        fillColor: color,
        fillOpacity: 1
      });

      const pct = Math.round(s.maxProbability * 100);
      const popupHtml = `
        <div style="font-family: Satoshi, system-ui, sans-serif; min-width: 190px; color: #000;">
          <div style="font-weight: 800; font-size: 14px; margin-bottom: 4px;">
            ${s.id} — ${s.label}
          </div>
          <div style="font-size: 12px; margin-bottom: 4px;">
            <strong>Predicted:</strong> ${s.dominantHazard} ${pct}% (${s.riskLevel})
          </div>
          <div style="font-size: 12px; margin-bottom: 4px;">
            <strong>Temp:</strong> ${s.tempC}°C · <strong>AQI:</strong> ${s.usAqi} → ${Math.round(s.predictedAqi24h)} · <strong>Rain:</strong> ${s.precipMmHr} mm/hr
          </div>
          <div style="font-size: 11.5px; font-weight: 700; color: ${matchingAlert ? '#b91c1c' : '#047857'};">
            ${matchingAlert ? `Alert: ${matchingAlert.msg}` : s.transferRecommended ? 'Flagged for alert transfer' : 'Routine watch'}
          </div>
        </div>
      `;

      circle.bindPopup(popupHtml);
      marker.bindPopup(popupHtml);
      circle.addTo(group);
      marker.addTo(group);
    });
  }, [analysis, packets]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: 340,
        borderRadius: 10,
        border: '2px solid #000',
        overflow: 'hidden',
        background: '#b7c6c2'
      }}
      aria-label="Predicted area risk map"
    />
  );
}
