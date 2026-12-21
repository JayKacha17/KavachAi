import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, X, QrCode } from 'lucide-react';
import type { MeshPacket } from '../types';
import { encodeWire } from '../lib/packet';

export function QrModal({ packet, onClose }: { packet: MeshPacket; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);
  const wire = encodeWire(packet, true);
  const bytes = new TextEncoder().encode(wire).length;

  useEffect(() => {
    if (ref.current) QRCode.toCanvas(ref.current, wire, { width: 230, margin: 1, errorCorrectionLevel: 'M' }).catch(() => {});
  }, [wire]);

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-head" style={{ marginBottom: 4 }}>
          <h3 className="card-title"><QrCode size={16} /> Offline QR Transfer</h3>
          <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
        </div>
        <div className="qr-box"><canvas ref={ref} /></div>
        <div className="tiny mono" style={{ marginBottom: 10 }}>
          {packet.id} · {bytes} B · TTL {packet.ttl} · {packet.status}
        </div>
        <div className="btn-row" style={{ justifyContent: 'center' }}>
          <button
            className="btn btn-sm"
            onClick={() => {
              void navigator.clipboard.writeText(wire);
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy JSON'}
          </button>
          <button className="btn btn-primary btn-sm" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
