import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha512';
import type { MeshPacket, VerificationStatus } from '../types';

ed.etc.sha512Sync = (...m: Uint8Array[]) => sha512(ed.etc.concatBytes(...m));

const COORD_PRIV_KEY = 'kavach_ai_coord_priv_v1';
const DEVICE_ALIAS_KEY = 'kavach_ai_alias_v1';

export interface CoordIdentity {
  privHex: string;
  pubHex: string;
  shortPub: string;
}

const toHex = (b: Uint8Array) => Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h: string) => {
  if (h.length % 2 !== 0) return new Uint8Array();
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
};

export function getOrCreateCoordIdentity(): CoordIdentity {
  let privHex = localStorage.getItem(COORD_PRIV_KEY);
  if (!privHex || privHex.length !== 64) {
    privHex = toHex(ed.utils.randomPrivateKey());
    localStorage.setItem(COORD_PRIV_KEY, privHex);
  }
  const pubHex = toHex(ed.getPublicKey(fromHex(privHex)));
  return { privHex, pubHex, shortPub: `${pubHex.slice(0, 8)}…${pubHex.slice(-6)}` };
}

export function getOrCreateAlias(): string {
  let a = localStorage.getItem(DEVICE_ALIAS_KEY);
  if (!a) {
    a = `NODE-${Math.floor(1000 + Math.random() * 9000).toString(16).toUpperCase()}`;
    localStorage.setItem(DEVICE_ALIAS_KEY, a);
  }
  return a;
}

export function canonicalPacket(
  p: Pick<MeshPacket, 'id' | 'type' | 'place' | 'sectors' | 'hazard' | 'sev' | 'ts' | 'msg'>
): string {
  return [p.id, p.type, p.place, p.sectors.join(','), p.hazard, p.sev, p.ts, p.msg].join('|');
}

export function signPacket(
  p: Pick<MeshPacket, 'id' | 'type' | 'place' | 'sectors' | 'hazard' | 'sev' | 'ts' | 'msg'>,
  privHex: string
): string {
  return toHex(ed.sign(new TextEncoder().encode(canonicalPacket(p)), fromHex(privHex)));
}

export function verifyPacket(
  p: Pick<MeshPacket, 'id' | 'type' | 'place' | 'sectors' | 'hazard' | 'sev' | 'ts' | 'msg' | 'sig'>,
  trustedPubHex: string
): VerificationStatus {
  if (p.type === 'REPORT' || p.type === 'SOS') return p.sig ? 'VERIFIED' : 'UNVERIFIED';
  if (!p.sig) return 'SPOOF_BLOCKED';
  try {
    return ed.verify(fromHex(p.sig), new TextEncoder().encode(canonicalPacket(p)), fromHex(trustedPubHex))
      ? 'VERIFIED'
      : 'SPOOF_BLOCKED';
  } catch {
    return 'SPOOF_BLOCKED';
  }
}
