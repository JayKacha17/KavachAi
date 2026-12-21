import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Bluetooth, BluetoothOff, Wifi, QrCode, Camera, Upload } from 'lucide-react';
import type { HopEvent, MeshNode, MeshPacket, PacketLogEntry } from '../types';
import { KAVACH_BLE_UUIDS, WIFI_HUB_URL, isBleSupported } from '../lib/transports';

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

export function MeshPage({
  packets,
  bleConnected,
  bleName,
  bleError,
  bleTelemetry,
  wifiStatus,
  onConnectBle,
  onDisconnectBle,
  onSyncWifi,
  onDecodeRaw,
  onShowQr
}: MeshPageProps) {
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
                setMsg(onDecodeRaw(hit.data));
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

  const latest = packets[0];

  return (
    <div className="stack-lg">
      <div className="page-head fade-up">
        <div>
          <h1 className="page-title">Offline Mesh</h1>
          <p className="subtitle">Hardware Web Bluetooth, local Wi-Fi hub sync, and QR data-mule packet transfer.</p>
        </div>
      </div>

      <div className="grid-2 fade-up">
        <div className="card">
          <div className="card-head">
            <h3 className="card-title"><Bluetooth size={16} color="#22d3ee" /> Web Bluetooth &amp; Wi-Fi Hub</h3>
            <span className={`chip ${bleConnected ? 'ok' : 'cyan'}`}>{bleConnected ? 'BLE Connected' : isBleSupported() ? 'Ready' : 'No WebBLE'}</span>
          </div>
          <div className="tiny mono" style={{ marginBottom: 8, wordBreak: 'break-all' }}>UUID: {KAVACH_BLE_UUIDS.SERVICE}</div>
          <div className="btn-row">
            {!bleConnected ? (
              <button className="btn btn-primary btn-sm" onClick={onConnectBle} disabled={!isBleSupported()}><Bluetooth size={13} /> Pair ESP32 Node</button>
            ) : (
              <button className="btn btn-danger btn-sm" onClick={onDisconnectBle}><BluetoothOff size={13} /> Disconnect {bleName}</button>
            )}
            <button className="btn btn-sm" onClick={onSyncWifi}><Wifi size={13} /> Sync {WIFI_HUB_URL}</button>
            {latest && <button className="btn btn-sm" onClick={() => onShowQr(latest)}><QrCode size={13} /> Latest QR</button>}
          </div>
          {bleError && <div className="tiny" style={{ color: '#fca5a5', marginTop: 8 }}>{bleError}</div>}
          {bleTelemetry && <div className="metric-box mono tiny" style={{ marginTop: 8 }}>{bleTelemetry}</div>}
          <div className="tiny" style={{ marginTop: 8 }}>Wi-Fi Hub status: {wifiStatus}</div>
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
                      setMsg(hit?.data ? onDecodeRaw(hit.data) : 'No QR detected.');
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
          <button className="btn btn-sm" disabled={!paste.trim()} onClick={() => { setMsg(onDecodeRaw(paste.trim())); setPaste(''); }}>Verify &amp; Import</button>
          {msg && <div className="metric-box tiny" style={{ marginTop: 8 }}>{msg}</div>}
        </div>
      </div>
    </div>
  );
}
