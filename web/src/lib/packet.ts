import type { MeshPacket, TransportChannel } from '../types';
import { verifyPacket } from './crypto';

export function makeId(prefix = 'p'): string {
  return `${prefix}${Date.now().toString(16).slice(-4)}${Math.random().toString(16).slice(2, 6)}`.slice(0, 10);
}

interface WirePacket {
  i: string;
  t: MeshPacket['type'];
  p: string; // place
  sec: string[];
  h: MeshPacket['hazard'];
  v: 1 | 2 | 3;
  l: number;
  ts: number;
  m: string;
  n: string;
  s?: string;
}

export function encodeWire(p: MeshPacket, withSig = true): string {
  const wire: WirePacket = {
    i: p.id,
    t: p.type,
    p: p.place,
    sec: p.sectors,
    h: p.hazard,
    v: p.sev,
    l: p.ttl,
    ts: p.ts,
    m: p.msg,
    n: p.sourceAlias
  };
  if (withSig && p.sig) wire.s = p.sig;
  return JSON.stringify(wire);
}

export function decodeWire(raw: string, trustedPubHex: string, transport: TransportChannel): MeshPacket | null {
  try {
    const w = JSON.parse(raw) as Partial<WirePacket>;
    if (!w.i || !w.t || !w.p || !w.h || !w.m) return null;
    const pkt: MeshPacket = {
      id: String(w.i),
      type: w.t,
      place: String(w.p),
      sectors: Array.isArray(w.sec) ? w.sec.map(String) : ['CENTER'],
      hazard: w.h,
      sev: w.v === 1 || w.v === 2 || w.v === 3 ? w.v : 2,
      ttl: typeof w.l === 'number' ? Math.max(0, w.l) : 3,
      ts: typeof w.ts === 'number' ? w.ts : Date.now(),
      msg: String(w.m),
      sourceAlias: w.n ?? 'MESH',
      sig: w.s,
      transport,
      status: 'UNVERIFIED',
      hops: 1
    };
    pkt.status = verifyPacket(pkt, trustedPubHex);
    return pkt;
  } catch {
    return null;
  }
}

export function buildSmsUri(pkt: MeshPacket): string {
  const body = `KAVACH|${pkt.type}|${pkt.hazard}|S${pkt.sev}|${pkt.sectors.join(',')}|${pkt.id}|${pkt.msg}`.slice(0, 155);
  return `sms:?body=${encodeURIComponent(body)}`;
}
