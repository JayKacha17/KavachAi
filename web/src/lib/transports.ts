import type {
  ConnectivityMode,
  HopEvent,
  MeshNode,
  MeshPacket,
  SectorAssessment,
  TransportChannel
} from '../types';
import { decodeWire, encodeWire } from './packet';

export const KAVACH_BLE_UUIDS = {
  SERVICE: '4fafc201-1fb5-459e-8fcc-c5c9c331914b',
  TX_CHAR: 'beb5483e-36e1-4688-b7f5-ea07361b26a8',
  RX_CHAR: 'cba1d466-344c-4be3-ab3f-189f80dd7518',
  SENSOR_CHAR: '6e400003-b5a3-f393-e0a9-e50e24dcca9e'
} as const;

export const WIFI_HUB_URL = 'http://192.168.4.1';

type BleCharLike = {
  writeValue: (d: BufferSource) => Promise<void>;
  readValue: () => Promise<DataView>;
  startNotifications: () => Promise<void>;
  addEventListener: (e: string, cb: (ev: Event) => void) => void;
};
type BleDeviceLike = {
  name?: string;
  gatt?: { connected: boolean; connect: () => Promise<{ getPrimaryService: (u: string) => Promise<{ getCharacteristic: (u: string) => Promise<BleCharLike> }> }>; disconnect: () => void };
  addEventListener: (e: string, cb: () => void) => void;
};

let bleDevice: BleDeviceLike | null = null;
let bleRx: BleCharLike | null = null;

export const isBleSupported = () => typeof navigator !== 'undefined' && 'bluetooth' in navigator;

export async function connectBleNode(
  pubHex: string,
  onPacket: (p: MeshPacket) => void,
  onTelemetry: (t: string) => void,
  onDisconnect: () => void
): Promise<string> {
  if (!isBleSupported()) throw new Error('Web Bluetooth unsupported here. Use Chrome/Edge or QR/Wi-Fi Hub.');
  const nav = navigator as Navigator & { bluetooth: { requestDevice: (o: unknown) => Promise<BleDeviceLike> } };
  const dev = await nav.bluetooth.requestDevice({ filters: [{ services: [KAVACH_BLE_UUIDS.SERVICE] }], optionalServices: [KAVACH_BLE_UUIDS.SERVICE] });
  dev.addEventListener('gattserverdisconnected', () => {
    bleRx = null;
    onDisconnect();
  });
  const srv = await dev.gatt!.connect();
  const svc = await srv.getPrimaryService(KAVACH_BLE_UUIDS.SERVICE);
  const tx = await svc.getCharacteristic(KAVACH_BLE_UUIDS.TX_CHAR);
  const rx = await svc.getCharacteristic(KAVACH_BLE_UUIDS.RX_CHAR);
  await tx.startNotifications();
  tx.addEventListener('characteristicvaluechanged', (ev) => {
    const val = (ev.target as unknown as { value?: DataView }).value;
    if (!val) return;
    const decoded = decodeWire(new TextDecoder().decode(val), pubHex, 'BLE_MESH');
    if (decoded) onPacket(decoded);
  });
  try {
    const sc = await svc.getCharacteristic(KAVACH_BLE_UUIDS.SENSOR_CHAR);
    onTelemetry(new TextDecoder().decode(await sc.readValue()));
    await sc.startNotifications();
    sc.addEventListener('characteristicvaluechanged', (ev) => {
      const val = (ev.target as unknown as { value?: DataView }).value;
      if (val) onTelemetry(new TextDecoder().decode(val));
    });
  } catch {
    // optional
  }
  bleDevice = dev;
  bleRx = rx;
  return dev.name || 'KavachMesh-Node';
}

export async function sendBlePacket(p: MeshPacket): Promise<boolean> {
  if (!bleRx || !bleDevice?.gatt?.connected) return false;
  const bytes = new TextEncoder().encode(encodeWire(p, true));
  for (let i = 0; i < bytes.length; i += 180) {
    await bleRx.writeValue(bytes.slice(i, i + 180));
  }
  await bleRx.writeValue(new TextEncoder().encode('\n'));
  return true;
}

export function disconnectBleNode(): void {
  if (bleDevice?.gatt?.connected) bleDevice.gatt.disconnect();
  bleDevice = null;
  bleRx = null;
}

export function pickTransport(mode: ConnectivityMode, bleOn: boolean): TransportChannel {
  if (mode === 'ONLINE') return 'HTTPS';
  if (mode === 'LOW_SIGNAL') return bleOn ? 'BLE_MESH' : 'SMS';
  return bleOn ? 'BLE_MESH' : 'QR_MULE';
}

export async function syncWifiHub(pkt: MeshPacket | null, pubHex: string): Promise<{ ok: boolean; packets: MeshPacket[]; telemetry?: string }> {
  try {
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 2400);
    if (pkt) {
      await fetch(`${WIFI_HUB_URL}/api/packet`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: encodeWire(pkt, true), signal: ctrl.signal });
    }
    const res = await fetch(`${WIFI_HUB_URL}/api/sync`, { signal: ctrl.signal });
    window.clearTimeout(t);
    if (!res.ok) return { ok: false, packets: [] };
    const data = (await res.json()) as { packets?: string[]; telemetry?: string };
    return {
      ok: true,
      packets: (data.packets ?? []).map((r) => decodeWire(r, pubHex, 'WIFI_HUB')).filter((x): x is MeshPacket => Boolean(x)),
      telemetry: data.telemetry
    };
  } catch {
    return { ok: false, packets: [] };
  }
}

export const DYNAMIC_EDGES: Array<[string, string]> = [
  ['CENTER', 'NORTH'],
  ['CENTER', 'SOUTH'],
  ['CENTER', 'EAST'],
  ['CENTER', 'WEST'],
  ['NORTH', 'EAST'],
  ['SOUTH', 'WEST']
];

export function buildNodesFromSectors(sectors: SectorAssessment[]): MeshNode[] {
  const coords: Record<string, [number, number]> = {
    CENTER: [290, 120],
    NORTH: [290, 42],
    SOUTH: [290, 198],
    EAST: [470, 120],
    WEST: [110, 120]
  };
  if (sectors.length === 0) {
    return Object.entries(coords).map(([id, [x, y]]) => ({
      id,
      label: id,
      x,
      y,
      online: true,
      riskLevel: 'LOW',
      transferRecommended: false,
      seenIds: [],
      bufferCount: 0
    }));
  }
  return sectors.map((s) => {
    const [x, y] = coords[s.id] ?? [290, 120];
    return {
      id: s.id,
      label: s.id === 'CENTER' ? s.label.split(',')[0] : s.id,
      x,
      y,
      online: true,
      riskLevel: s.riskLevel,
      transferRecommended: s.transferRecommended,
      seenIds: [],
      bufferCount: 0
    };
  });
}

export function simulateDynamicFlood(
  nodes: MeshNode[],
  pkt: MeshPacket,
  originId = 'CENTER'
): { nodes: MeshNode[]; events: HopEvent[]; reached: number } {
  const cloned = nodes.map((n) => ({ ...n, seenIds: [...n.seenIds] }));
  const map = new Map(cloned.map((n) => [n.id, n]));
  const events: HopEvent[] = [];
  const reached = new Set<string>([originId]);
  const q: Array<{ id: string; ttl: number }> = [{ id: originId, ttl: pkt.ttl }];
  const origin = map.get(originId);
  if (origin && !origin.seenIds.includes(pkt.id)) origin.seenIds.push(pkt.id);

  const adj = (id: string) => DYNAMIC_EDGES.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));
  let seq = 0;

  while (q.length) {
    const cur = q.shift()!;
    if (cur.ttl <= 0) continue;
    for (const nextId of adj(cur.id)) {
      const target = map.get(nextId);
      if (!target) continue;
      seq += 1;
      if (pkt.status === 'SPOOF_BLOCKED') {
        events.push({ id: `${pkt.id}-${seq}`, from: cur.id, to: nextId, action: 'SPOOF_DROP', ttl: cur.ttl - 1 });
        continue;
      }
      if (!target.online) {
        target.bufferCount += 1;
        events.push({ id: `${pkt.id}-${seq}`, from: cur.id, to: nextId, action: 'BUFFERED', ttl: cur.ttl - 1 });
        continue;
      }
      if (target.seenIds.includes(pkt.id)) {
        events.push({ id: `${pkt.id}-${seq}`, from: cur.id, to: nextId, action: 'DEDUP_DROP', ttl: cur.ttl - 1 });
        continue;
      }
      target.seenIds.push(pkt.id);
      reached.add(nextId);
      events.push({ id: `${pkt.id}-${seq}`, from: cur.id, to: nextId, action: 'RELAY', ttl: cur.ttl - 1 });
      if (target.transferRecommended) {
        events.push({ id: `${pkt.id}-a-${seq}`, from: nextId, to: cur.id, action: 'ACK', ttl: 1 });
      }
      q.push({ id: nextId, ttl: cur.ttl - 1 });
    }
  }
  return { nodes: cloned, events, reached: reached.size };
}
