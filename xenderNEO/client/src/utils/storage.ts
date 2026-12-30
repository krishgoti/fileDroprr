import { safeRandomId } from './crypto.ts';
import type {
  DeviceType, EventSeverity, FileCollection, IndexedFileRecord,
  SecurityEvent, TransferRecord, TrustedDevice,
} from '../types/protocol.ts';

const DB_NAME = 'xender-neo-local-db';
const DB_VERSION = 1;

export const DEFAULT_COLLECTIONS: FileCollection[] = [
  { id: 'college-docs', name: 'College Documents', color: '#1E7BFF', system: true },
  { id: 'photos', name: 'Photos', color: '#10B981', system: true },
  { id: 'work-files', name: 'Work Files', color: '#F59E0B', system: true },
  { id: 'videos', name: 'Videos', color: '#8B5CF6', system: true },
  { id: 'personal', name: 'Personal Files', color: '#06B6D4', system: true },
];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('files')) {
        const files = db.createObjectStore('files', { keyPath: 'id' });
        files.createIndex('category', 'category', { unique: false });
        files.createIndex('sha256', 'sha256', { unique: false });
        files.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('transfers')) {
        const tx = db.createObjectStore('transfers', { keyPath: 'id' });
        tx.createIndex('status', 'status', { unique: false });
        tx.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('trustedDevices')) db.createObjectStore('trustedDevices', { keyPath: 'deviceId' });
      if (!db.objectStoreNames.contains('collections')) db.createObjectStore('collections', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('securityEvents')) {
        db.createObjectStore('securityEvents', { keyPath: 'id' }).createIndex('timestamp', 'timestamp', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbPromise = null; reject(req.error || new Error('IndexedDB open failed')); };
  });
  return dbPromise;
}

async function runTx<T = unknown>(storeName: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    let result: T;
    try {
      const req = fn(tx.objectStore(storeName));
      if (req && typeof req.onsuccess !== 'undefined') req.onsuccess = () => { result = req.result; };
    } catch (err) { reject(err); return; }
    tx.oncomplete = () => resolve(result!);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

const getAll = <T>(s: string) => runTx<T[]>(s, 'readonly', (st) => st.getAll() as IDBRequest<T[]>);
const getByKey = <T>(s: string, k: IDBValidKey) => runTx<T | undefined>(s, 'readonly', (st) => st.get(k) as IDBRequest<T | undefined>);
const putItem = <T>(s: string, item: T) => runTx(s, 'readwrite', (st) => st.put(item));
const deleteItem = (s: string, k: IDBValidKey) => runTx(s, 'readwrite', (st) => st.delete(k));
const clearStore = (s: string) => runTx(s, 'readwrite', (st) => st.clear());

export function categorizeFile(name = '', mime = ''): string {
  const m = mime.toLowerCase();
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'heic'].includes(ext)) return 'Images';
  if (m.startsWith('video/') || ['mp4', 'mkv', 'webm', 'mov', 'avi', 'wmv', 'm4v'].includes(ext)) return 'Videos';
  if (m.startsWith('audio/') || ['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'opus'].includes(ext)) return 'Audio';
  if (m.includes('pdf') || m.includes('word') || m.includes('excel') || m.includes('spreadsheet') || m.includes('presentation') || m.startsWith('text/') || ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv', 'json', 'rtf'].includes(ext)) return 'Documents';
  if (m.includes('zip') || m.includes('tar') || m.includes('rar') || m.includes('7z') || ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'].includes(ext)) return 'Archives';
  if (['apk', 'xapk', 'apks', 'aab', 'exe', 'msi', 'dmg', 'pkg', 'deb', 'rpm', 'appimage', 'ipa'].includes(ext)) return 'APK / Apps';
  return 'Other';
}

export const LocalStore = {
  async saveFile(entry: Partial<IndexedFileRecord> & { name: string; size: number }): Promise<IndexedFileRecord> {
    const rec: IndexedFileRecord = {
      id: entry.id || safeRandomId(), name: entry.name, relativePath: entry.relativePath || entry.name,
      size: entry.size, type: entry.type || 'application/octet-stream', category: categorizeFile(entry.name, entry.type),
      sha256: (entry.sha256 || '').toLowerCase(), verified: Boolean(entry.verified),
      sourceDevice: entry.sourceDevice || 'Local Peer', direction: entry.direction || 'received',
      collectionIds: Array.isArray(entry.collectionIds) ? entry.collectionIds : [],
      createdAt: entry.createdAt || Date.now(), blob: entry.blob || null,
    };
    await putItem('files', rec);
    return rec;
  },
  async listFiles(): Promise<IndexedFileRecord[]> {
    const rows = ((await getAll<IndexedFileRecord>('files')) || []).map((r) => ({
      ...r,
      // Re-categorize older records so APK/Apps grouping stays consistent
      category: categorizeFile(r.name, r.type),
    }));
    return rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  },
  async deleteFile(id: string): Promise<void> { await deleteItem('files', id); },
  async updateFileCollections(id: string, collectionIds: string[]): Promise<IndexedFileRecord | null> {
    const target = await getByKey<IndexedFileRecord>('files', id);
    if (!target) return null;
    target.collectionIds = collectionIds;
    await putItem('files', target);
    return target;
  },
  async clearFiles(): Promise<void> { await clearStore('files'); },
  async saveTransfer(item: Omit<TransferRecord, 'updatedAt'>): Promise<TransferRecord> {
    const rec: TransferRecord = { ...item, updatedAt: Date.now() };
    await putItem('transfers', rec);
    return rec;
  },
  async listTransfers(): Promise<TransferRecord[]> { return ((await getAll<TransferRecord>('transfers')) || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); },
  async clearTransfers(): Promise<void> { await clearStore('transfers'); },
  async trustDevice(device: { deviceId: string; name: string; deviceType?: DeviceType; platform?: string }): Promise<TrustedDevice> {
    const rec: TrustedDevice = {
      deviceId: device.deviceId, name: device.name || 'Trusted Device',
      deviceType: device.deviceType || 'browser', platform: device.platform || 'Browser',
      trustedAt: Date.now(), lastConnectedAt: Date.now(),
    };
    await putItem('trustedDevices', rec);
    return rec;
  },
  async listTrustedDevices(): Promise<TrustedDevice[]> { return ((await getAll<TrustedDevice>('trustedDevices')) || []).sort((a, b) => (b.lastConnectedAt || 0) - (a.lastConnectedAt || 0)); },
  async removeTrustedDevice(deviceId: string): Promise<void> { await deleteItem('trustedDevices', deviceId); },
  async listCollections(): Promise<FileCollection[]> {
    let rows = (await getAll<FileCollection>('collections')) || [];
    if (rows.length === 0) { for (const c of DEFAULT_COLLECTIONS) await putItem('collections', c); rows = [...DEFAULT_COLLECTIONS]; }
    return rows;
  },
  async createCollection(name: string, color = '#1E7BFF'): Promise<FileCollection> {
    const col: FileCollection = { id: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`, name: name.trim().slice(0, 40), color, system: false };
    await putItem('collections', col);
    return col;
  },
  async logSecurityEvent(type: string, title: string, detail = '', severity: EventSeverity = 'info'): Promise<SecurityEvent> {
    const ev: SecurityEvent = { id: safeRandomId(), type, title, detail, severity, timestamp: Date.now() };
    await putItem('securityEvents', ev);
    const all = ((await getAll<SecurityEvent>('securityEvents')) || []).sort((a, b) => b.timestamp - a.timestamp);
    if (all.length > 100) for (const old of all.slice(100)) await deleteItem('securityEvents', old.id);
    return ev;
  },
  async listSecurityEvents(): Promise<SecurityEvent[]> { return ((await getAll<SecurityEvent>('securityEvents')) || []).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)); },
  async clearSecurityEvents(): Promise<void> { await clearStore('securityEvents'); },
  async setSetting(key: string, value: unknown): Promise<void> { await putItem('settings', { key, value }); },
  async getAllSettings(): Promise<Record<string, unknown>> {
    const map: Record<string, unknown> = {};
    for (const r of (await getAll<{ key: string; value: unknown }>('settings')) || []) map[r.key] = r.value;
    return map;
  },
};

export function detectDeviceProfile(): { deviceType: DeviceType; platform: string; defaultName: string } {
  if (typeof navigator === 'undefined') return { deviceType: 'browser', platform: 'Browser', defaultName: 'fileDroprr Device' };
  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isTablet = /iPad|Tablet/i.test(ua) || (isAndroid && !/Mobile/i.test(ua));
  const isMobile = /Mobi|iPhone/i.test(ua) && !isTablet;
  const isWindows = /Windows/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua);
  const isLinux = /Linux/i.test(ua) && !isAndroid;
  const deviceType: DeviceType = isTablet ? 'tablet' : isMobile || isAndroid ? 'mobile' : 'desktop';
  const platform = isAndroid ? 'Android' : isIOS ? 'iOS' : isWindows ? 'Windows PC' : isMac ? 'Mac' : isLinux ? 'Linux PC' : 'Browser';
  const browser = /Edg/i.test(ua) ? 'Edge' : /Chrome/i.test(ua) ? 'Chrome' : /Firefox/i.test(ua) ? 'Firefox' : /Safari/i.test(ua) ? 'Safari' : 'Browser';
  return { deviceType, platform: `${platform} · ${browser}`, defaultName: `${platform} (${browser})` };
}

export function getOrCreateDeviceId(): string {
  try {
    const key = 'xender-neo-device-id';
    let id = localStorage.getItem(key);
    if (!id) { id = `neo-${safeRandomId().slice(0, 12)}`; localStorage.setItem(key, id); }
    return id;
  } catch { return `neo-${Math.random().toString(36).slice(2, 10)}`; }
}
