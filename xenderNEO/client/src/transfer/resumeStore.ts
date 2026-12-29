import { ChunkBitmap } from './chunkConfig.ts';
import { RESUME_MANIFEST_TTL_MS } from './resumeProtocol.ts';
import { estimateAvailableStorageBytes } from './streamWriter.ts';
import type { TransferLifecycleState } from './transferState.ts';

const RESUME_DB_NAME = 'xender-neo-resume-db';
const RESUME_DB_VERSION = 1;
const MIN_QUOTA_HEADROOM_BYTES = 48 * 1024 * 1024; // Leave 48 MB breathing room

export interface ResumeManifest {
  transferId: string;
  sessionCode: string;
  role: 'sender' | 'receiver';
  fileId: string;
  fileName: string;
  relativePath: string;
  fileSize: number;
  mimeType: string;
  expectedSha256: string;
  chunkSize: number;
  totalChunks: number;
  bitmapBase64: string;
  bytesConfirmed: number;
  state: TransferLifecycleState;
  retryCount: number;
  maxRetries: number;
  peerName: string;
  peerPlatform: string;
  storageWarning?: string;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
}

interface StoredChunk {
  key: string;
  transferId: string;
  chunkIndex: number;
  data: ArrayBuffer;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openResumeDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(RESUME_DB_NAME, RESUME_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('manifests')) {
        const manifests = db.createObjectStore('manifests', { keyPath: 'transferId' });
        manifests.createIndex('updatedAt', 'updatedAt', { unique: false });
        manifests.createIndex('state', 'state', { unique: false });
      }
      if (!db.objectStoreNames.contains('chunks')) {
        const chunks = db.createObjectStore('chunks', { keyPath: 'key' });
        chunks.createIndex('byTransfer', 'transferId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Failed to open resumable transfer store'));
    };
  });
  return dbPromise;
}

function chunkKey(transferId: string, chunkIndex: number): string {
  return `${transferId}:${chunkIndex}`;
}

export const ResumeStore = {
  async canPersistBytes(additionalBytes: number): Promise<boolean> {
    const avail = await estimateAvailableStorageBytes();
    if (avail === null) return true; // Browser did not report quota — attempt gracefully
    return avail > additionalBytes + MIN_QUOTA_HEADROOM_BYTES;
  },

  async saveManifest(manifest: ResumeManifest): Promise<boolean> {
    try {
      const db = await openResumeDb();
      return await new Promise<boolean>((resolve) => {
        const tx = db.transaction('manifests', 'readwrite');
        tx.objectStore('manifests').put({
          ...manifest,
          updatedAt: Date.now(),
          expiresAt: manifest.expiresAt || Date.now() + RESUME_MANIFEST_TTL_MS,
        });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      });
    } catch {
      return false;
    }
  },

  async loadManifest(transferId: string): Promise<ResumeManifest | null> {
    try {
      const db = await openResumeDb();
      return await new Promise<ResumeManifest | null>((resolve) => {
        const tx = db.transaction('manifests', 'readonly');
        const req = tx.objectStore('manifests').get(transferId);
        req.onsuccess = () => resolve((req.result as ResumeManifest) || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  },

  async listResumableManifests(): Promise<ResumeManifest[]> {
    try {
      const db = await openResumeDb();
      const now = Date.now();
      return await new Promise<ResumeManifest[]>((resolve) => {
        const tx = db.transaction('manifests', 'readonly');
        const req = tx.objectStore('manifests').getAll();
        req.onsuccess = () => {
          const all = ((req.result as ResumeManifest[]) || [])
            .filter((m) => m.expiresAt > now && m.state !== 'COMPLETED' && m.state !== 'CANCELLED')
            .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
          resolve(all);
        };
        req.onerror = () => resolve([]);
      });
    } catch {
      return [];
    }
  },

  async saveChunk(transferId: string, chunkIndex: number, payload: Uint8Array): Promise<boolean> {
    try {
      const db = await openResumeDb();
      const copy = payload.slice().buffer;
      const entry: StoredChunk = { key: chunkKey(transferId, chunkIndex), transferId, chunkIndex, data: copy };
      return await new Promise<boolean>((resolve) => {
        const tx = db.transaction('chunks', 'readwrite');
        tx.objectStore('chunks').put(entry);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      });
    } catch {
      return false;
    }
  },

  /**
   * Batches multiple chunk writes in one IDB transaction for much higher throughput.
   */
  async saveChunkBatch(transferId: string, entries: Array<{ idx: number; payload: Uint8Array }>): Promise<boolean> {
    if (!entries.length) return true;
    try {
      const db = await openResumeDb();
      return await new Promise<boolean>((resolve) => {
        const tx = db.transaction('chunks', 'readwrite');
        const store = tx.objectStore('chunks');
        for (const e of entries) {
          store.put({
            key: chunkKey(transferId, e.idx),
            transferId,
            chunkIndex: e.idx,
            data: e.payload.slice().buffer,
          } satisfies StoredChunk);
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      });
    } catch {
      return false;
    }
  },

  /**
   * Verifies which chunks actually survive in IndexedDB (protects against browser eviction).
   */
  async rebuildBitmapFromStoredChunks(transferId: string, totalChunks: number): Promise<{ bitmap: ChunkBitmap; bytesConfirmed: number }> {
    const bitmap = new ChunkBitmap(totalChunks);
    let bytesConfirmed = 0;
    try {
      const db = await openResumeDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction('chunks', 'readonly');
        const idx = tx.objectStore('chunks').index('byTransfer');
        const req = idx.openCursor(IDBKeyRange.only(transferId));
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) { resolve(); return; }
          const val = cursor.value as StoredChunk;
          if (val && typeof val.chunkIndex === 'number' && val.data instanceof ArrayBuffer) {
            if (bitmap.mark(val.chunkIndex)) bytesConfirmed += val.data.byteLength;
          }
          cursor.continue();
        };
        req.onerror = () => resolve();
      });
    } catch { /* ignore */ }
    return { bitmap, bytesConfirmed };
  },

  /**
   * Streams persisted chunks into a writer (used when resuming after refresh or disconnect).
   */
  async replayChunksToWriter(
    transferId: string,
    totalChunks: number,
    writeFn: (chunkIndex: number, payload: Uint8Array) => Promise<void>,
  ): Promise<{ bitmap: ChunkBitmap; bytesConfirmed: number }> {
    const bitmap = new ChunkBitmap(totalChunks);
    let bytesConfirmed = 0;
    try {
      const db = await openResumeDb();
      const rows = await new Promise<StoredChunk[]>((resolve) => {
        const tx = db.transaction('chunks', 'readonly');
        const idx = tx.objectStore('chunks').index('byTransfer');
        const req = idx.getAll(IDBKeyRange.only(transferId));
        req.onsuccess = () => resolve((req.result as StoredChunk[]) || []);
        req.onerror = () => resolve([]);
      });
      rows.sort((a, b) => a.chunkIndex - b.chunkIndex);
      for (const row of rows) {
        if (row.data instanceof ArrayBuffer && bitmap.mark(row.chunkIndex)) {
          const view = new Uint8Array(row.data);
          await writeFn(row.chunkIndex, view);
          bytesConfirmed += view.byteLength;
        }
      }
    } catch { /* ignore */ }
    return { bitmap, bytesConfirmed };
  },

  async deleteTransferState(transferId: string): Promise<void> {
    try {
      const db = await openResumeDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(['manifests', 'chunks'], 'readwrite');
        tx.objectStore('manifests').delete(transferId);
        const idx = tx.objectStore('chunks').index('byTransfer');
        const req = idx.openKeyCursor(IDBKeyRange.only(transferId));
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return;
          tx.objectStore('chunks').delete(cursor.primaryKey);
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    } catch { /* ignore */ }
  },

  async pruneExpiredManifests(): Promise<number> {
    let removed = 0;
    try {
      const db = await openResumeDb();
      const now = Date.now();
      const expiredIds = await new Promise<string[]>((resolve) => {
        const tx = db.transaction('manifests', 'readonly');
        const req = tx.objectStore('manifests').getAll();
        req.onsuccess = () => {
          const list = ((req.result as ResumeManifest[]) || [])
            .filter((m) => m.expiresAt <= now)
            .map((m) => m.transferId);
          resolve(list);
        };
        req.onerror = () => resolve([]);
      });
      for (const id of expiredIds) {
        await this.deleteTransferState(id);
        removed += 1;
      }
    } catch { /* ignore */ }
    return removed;
  },
};
