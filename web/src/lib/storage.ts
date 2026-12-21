import type { AnalysisResult, CitizenReport, GeoLocation, MeshPacket, PacketLogEntry } from '../types';

const DB_NAME = 'kavach_ai_db_v1';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('packets')) db.createObjectStore('packets', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('reports')) db.createObjectStore('reports', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('logs')) db.createObjectStore('logs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function put<T>(store: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((res, rej) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {
    // ignore
  }
}

async function all<T>(store: string): Promise<T[]> {
  try {
    const db = await openDb();
    return await new Promise<T[]>((res, rej) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => res((req.result as T[]) ?? []);
      req.onerror = () => rej(req.error);
    });
  } catch {
    return [];
  }
}

export const savePacket = (p: MeshPacket) => put('packets', p);
export const loadPackets = async () => (await all<MeshPacket>('packets')).sort((a, b) => b.ts - a.ts);
export const saveReport = (r: CitizenReport) => put('reports', r);
export const loadReports = async () => (await all<CitizenReport>('reports')).sort((a, b) => b.ts - a.ts);
export const saveLog = (l: PacketLogEntry) => put('logs', l);
export const loadLogs = async () => (await all<PacketLogEntry>('logs')).sort((a, b) => b.ts - a.ts).slice(0, 60);
export const saveAnalysis = (a: AnalysisResult) => put('meta', { key: 'latest_analysis', value: a });
export const saveLocation = (l: GeoLocation) => put('meta', { key: 'last_location', value: l });

export async function loadMeta<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise<T | null>((res) => {
      const tx = db.transaction('meta', 'readonly');
      const req = tx.objectStore('meta').get(key);
      req.onsuccess = () => res((req.result?.value as T) ?? null);
      req.onerror = () => res(null);
    });
  } catch {
    return null;
  }
}
