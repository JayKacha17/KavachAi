import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Bluetooth, BluetoothOff, Wifi, QrCode, Camera, Upload, Radio, Send } from 'lucide-react';
import type { HopEvent, MeshNode, MeshPacket, PacketLogEntry } from '../types';
import { DYNAMIC_EDGES, KAVACH_BLE_UUIDS, WIFI_HUB_URL, isBleSupported } from '../lib/transports';

interface MeshPageProps {
  nodes: MeshNode[];
  hopEvents: HopEvent[];
  packets: MeshPacket[];
  logs: PacketLogEntry[];
  bleConnected: boolean;
  bleName: string | null;
  bleError: string | null;
  bleTelemetry: string | null;
  wifiStatus: string;
  autoMeshEnabled: boolean;
  autoQueueCount: number;
  lastAutoRelayAt: number | null;
  onToggleAutoMesh: () => void;
  onToggleNode: (id: string) => void;
  onSimulateFlood: () => void;
  onConnectBle: () => void;
  onDisconnectBle: () => void;
  onSyncWifi: () => void;
  onDecodeRaw: (raw: string) => string;
  onShowQr: (p: MeshPacket) => void;
}

export function MeshPage(props: MeshPageProps) {
  const [paste, setPaste] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [camOn, setCamOn] = useState(false);
  const vRef = useRef<HTMLVideoElement | null>(null);
  const cRef = useRef<HTMLCanvasElement | null>(null);
  const sRef = useRef<MediaStream | null>(null);
  const rRef = useRef<number | null>(null);

  const stop = () => {
    if (rRef.current) cancelAnimationFrame(rRef.current);
    sRef.current?.getTracks().forEach((t) => t.stop());
    sRef.current = null;
    setCamOn(false);
  };
  useEffect(() => stop, []);

  const startCam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      sRef.current = stream;
      setCamOn(true);
      requestAnimationFrame(() => {
        if (!vRef.current) return;
        vRef.current.srcObject = stream;
        void vRef.current.play();
        const tick = () => {
          const v = vRef.current;
          const c = cRef.current;
          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d');
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const hit = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
              if (hit?.data) {
                setMsg(props.onDecodeRaw(hit.data));
                stop();
                return;
              }
            }
          }
          rRef.current = requestAnimationFrame(tick);
        };
        rRef.current = requestAnimationFrame(tick);
      });
    } catch {
      setMsg('Camera unavailable — upload a QR image or paste wire JSON.');
    }
  };

  const nodeMap = new Map(props.nodes.map((n) => [n.id, n]));
  const latest = props.packets[0];

  return (
    <div className="stack-lg">
      <div className="page-head fade-up">
        <div>
          <h1 className="page-title">Mesh &amp; Transports Division</h1>
          <p className="subtitle">Dynamic 5-sector relay topology driven directly by ML risk scores + real ESP32 &amp; QR transports.</p>
        </div>
        <div className="btn-row">
          <button
            className={`btn btn-sm ${props.autoMeshEnabled ? 'btn-emerald' : ''}`}
            onClick={props.onToggleAutoMesh}
          >
            <Radio size={13} /> Auto Offline Relay: {props.autoMeshEnabled ? 'ON' : 'OFF'}
          </button>
          <button className="btn btn-primary btn-sm" onClick={props.onSimulateFlood}><Send size={13} /> Test Relay Hop</button>
        </div>
      </div>

      {/* Automated Store-and-Forward Status Strip */}
      <div className="grid-4 fade-up">
        <div className="metric-box card">
          <div className="metric-lbl">Auto-Failover Relay</div>
          <div className="metric-val" style={{ fontSize: 18, color: props.autoMeshEnabled ? 'var(--emerald)' : 'var(--muted)' }}>
            {props.autoMeshEnabled ? 'Active' : 'Paused'}
          </div>
          <div className="tiny">Routes automatically when internet drops</div>
        </div>
        <div className="metric-box card">
          <div className="metric-lbl">Store-and-Forward Queue</div>
          <div className="metric-val" style={{ fontSize: 18, color: props.autoQueueCount > 0 ? 'var(--amber)' : 'var(--cyan)' }}>
            {props.autoQueueCount}
          </div>
          <div className="tiny">Buffered for offline sectors &amp; auto-flush</div>
        </div>
        <div className="metric-box card">
          <div className="metric-lbl">Areas Online</div>
          <div className="metric-val" style={{ fontSize: 18, color: 'var(--cyan)' }}>
            {props.nodes.filter((n) => n.online).length}/{props.nodes.length}
          </div>
          <div className="tiny">Offline sectors auto-receive on reconnect</div>
        </div>
        <div className="metric-box card">
          <div className="metric-lbl">Last Auto-Relay</div>
          <div className="metric-val mono" style={{ fontSize: 15 }}>
            {props.lastAutoRelayAt ? new Date(props.lastAutoRelayAt).toLocaleTimeString() : 'Waiting'}
          </div>
          <div className="tiny">BLE → Wi-Fi Hub → Sector Flood</div>
        </div>
      </div>

      <div className="card fade-up">
        <div className="card-head">
          <h2 className="card-title"><Radio size={16} color="#22d3ee" /> Dynamic Sector Mesh Topology (Click node to toggle offline)</h2>
        </div>
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10 }}>
          <svg viewBox="0 0 580 245" width="100%" height="235">
            {DYNAMIC_EDGES.map(([aId, bId]) => {
              const a = nodeMap.get(aId);
              const b = nodeMap.get(bId);
              if (!a || !b) return null;
              const ev = props.hopEvents.find((e) => (e.from === aId && e.to === bId) || (e.from === bId && e.to === aId));
              const col = !a.online || !b.online ? 'rgba(245,158,11,0.4)' : ev?.action === 'SPOOF_DROP' ? '#ef4444' : ev?.action === 'ACK' ? '#10b981' : ev?.action === 'RELAY' ? '#22d3ee' : 'rgba(148,163,184,0.28)';
              return <line key={`${aId}-${bId}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={col} strokeWidth={ev ? 3 : 1.8} strokeDasharray={!a.online || !b.online ? '6 5' : undefined} />;
            })}
            {props.nodes.map((n) => {
              const stroke = !n.online ? '#f59e0b' : n.riskLevel === 'CRITICAL' ? '#ef4444' : n.riskLevel === 'ELEVATED' ? '#f59e0b' : '#22d3ee';
              return (
                <g key={n.id} onClick={() => props.onToggleNode(n.id)} style={{ cursor: 'pointer' }}>
                  <circle cx={n.x} cy={n.y} r={24} fill={!n.online ? '#451a03' : '#10203a'} stroke={stroke} strokeWidth={2.5} />
                  <text x={n.x} y={n.y + 4} textAnchor="middle" fill="#f8fafc" fontSize="10" fontWeight="700">{n.online ? `${n.seenIds.length}pk` : 'BUF'}</text>
                  <text x={n.x} y={n.y + 39} textAnchor="middle" fill="var(--text)" fontSize="11" fontWeight="600">{n.label}</text>
                </g>
              );
            })}
          </svg>
        </div>
        {props.hopEvents.length > 0 && (
          <div className="btn-row" style={{ marginTop: 10 }}>
            {props.hopEvents.slice(0, 8).map((ev) => (
              <span key={ev.id} className={`chip ${ev.action === 'ACK' ? 'ok' : ev.action === 'SPOOF_DROP' ? 'crit' : 'cyan'}`} style={{ fontSize: 10 }}>
                {ev.from}→{ev.to} · {ev.action}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-head">
            <h3 className="card-title"><Bluetooth size={16} color="#22d3ee" /> Web Bluetooth &amp; Wi-Fi Hub</h3>
            <span className={`chip ${props.bleConnected ? 'ok' : 'cyan'}`}>{props.bleConnected ? 'BLE Connected' : isBleSupported() ? 'Ready' : 'No WebBLE'}</span>
          </div>
          <div className="tiny mono" style={{ marginBottom: 8, wordBreak: 'break-all' }}>UUID: {KAVACH_BLE_UUIDS.SERVICE}</div>
          <div className="btn-row">
            {!props.bleConnected ? (
              <button className="btn btn-primary btn-sm" onClick={props.onConnectBle} disabled={!isBleSupported()}><Bluetooth size={13} /> Pair ESP32 Node</button>
            ) : (
              <button className="btn btn-danger btn-sm" onClick={props.onDisconnectBle}><BluetoothOff size={13} /> Disconnect {props.bleName}</button>
            )}
            <button className="btn btn-sm" onClick={props.onSyncWifi}><Wifi size={13} /> Sync {WIFI_HUB_URL}</button>
            {latest && <button className="btn btn-sm" onClick={() => props.onShowQr(latest)}><QrCode size={13} /> Latest QR</button>}
          </div>
          {props.bleError && <div className="tiny" style={{ color: '#fca5a5', marginTop: 8 }}>{props.bleError}</div>}
          {props.bleTelemetry && <div className="metric-box mono tiny" style={{ marginTop: 8 }}>{props.bleTelemetry}</div>}
          <div className="tiny" style={{ marginTop: 8 }}>Wi-Fi Hub status: {props.wifiStatus}</div>
        </div>

        <div className="card">
          <div className="card-head"><h3 className="card-title"><QrCode size={16} color="#10b981" /> QR Data-Mule Receiver</h3></div>
          <div className="btn-row" style={{ marginBottom: 8 }}>
            {!camOn ? (
              <button className="btn btn-primary btn-sm" onClick={() => void startCam()}><Camera size={13} /> Open Camera</button>
            ) : (
              <button className="btn btn-danger btn-sm" onClick={stop}>Stop</button>
            )}
            <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={13} /> Upload QR
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const rd = new FileReader();
                  rd.onload = () => {
                    const img = new Image();
                    img.onload = () => {
                      const cv = document.createElement('canvas');
                      cv.width = img.width; cv.height = img.height;
                      const ctx = cv.getContext('2d');
                      if (!ctx) return;
                      ctx.drawImage(img, 0, 0);
                      const hit = jsQR(ctx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height);
                      setMsg(hit?.data ? props.onDecodeRaw(hit.data) : 'No QR detected.');
                    };
                    img.src = String(rd.result);
                  };
                  rd.readAsDataURL(f);
                }}
              />
            </label>
          </div>
          {camOn && <video ref={vRef} muted playsInline style={{ width: '100%', maxHeight: 160, borderRadius: 8, marginBottom: 8 }} />}
          <canvas ref={cRef} style={{ display: 'none' }} />
          <div className="field"><textarea rows={2} placeholder="Paste raw wire JSON…" value={paste} onChange={(e) => setPaste(e.target.value)} /></div>
          <button className="btn btn-sm" disabled={!paste.trim()} onClick={() => { setMsg(props.onDecodeRaw(paste.trim())); setPaste(''); }}>Verify &amp; Import</button>
          {msg && <div className="metric-box tiny" style={{ marginTop: 8 }}>{msg}</div>}
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h3 className="card-title">Packet Inspector Log</h3><span className="tiny mono">{props.logs.length}</span></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Time</th><th>ID</th><th>Type</th><th>Dir</th><th>Transport</th><th>Bytes</th><th>Security</th><th>Route</th></tr></thead>
            <tbody>
              {props.logs.length === 0 ? (
                <tr><td colSpan={8} className="muted">No packets transmitted yet.</td></tr>
              ) : (
                props.logs.slice(0, 15).map((l) => (
                  <tr key={l.id}>
                    <td className="mono">{new Date(l.ts).toLocaleTimeString()}</td>
                    <td className="mono">{l.packetId}</td>
                    <td>{l.type}</td>
                    <td>{l.direction}</td>
                    <td>{l.transport}</td>
                    <td className="mono">{l.bytes}B</td>
                    <td><span className={`chip ${l.status === 'VERIFIED' ? 'ok' : l.status === 'SPOOF_BLOCKED' ? 'crit' : 'warn'}`} style={{ fontSize: 10 }}>{l.status}</span></td>
                    <td className="tiny">{l.route}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
