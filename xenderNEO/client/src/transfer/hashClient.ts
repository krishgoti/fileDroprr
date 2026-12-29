import { sha256 } from 'js-sha256';

let workerInstance: Worker | null = null;
let workerFailed = false;
let reqSeq = 0;

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (workerInstance) return workerInstance;
  try {
    workerInstance = new Worker(new URL('./hashWorker.ts', import.meta.url), { type: 'module' });
    return workerInstance;
  } catch {
    workerFailed = true;
    return null;
  }
}

/**
 * Full streaming SHA-256 computed off the main thread in a Web Worker using 4 MB slices.
 * Works identically on plain HTTP LAN origins (where crypto.subtle is unavailable) AND HTTPS,
 * with constant low memory usage even for 1–2 GB+ files.
 */
export async function computeStreamingSha256InWorker(
  blob: Blob,
  onProgress?: (percent: number) => void,
  chunkSize = 4 * 1024 * 1024,
): Promise<string> {
  const worker = getWorker();
  if (worker) {
    const id = `h-${Date.now()}-${++reqSeq}`;
    try {
      return await new Promise<string>((resolve, reject) => {
        const onMessage = (ev: MessageEvent<{ type: string; id: string; percent?: number; digest?: string; error?: string }>) => {
          const d = ev.data;
          if (!d || d.id !== id) return;
          if (d.type === 'progress') {
            onProgress?.(d.percent ?? 0);
          } else if (d.type === 'done' && d.digest) {
            worker.removeEventListener('message', onMessage);
            worker.removeEventListener('error', onError);
            resolve(d.digest);
          } else if (d.type === 'error') {
            worker.removeEventListener('message', onMessage);
            worker.removeEventListener('error', onError);
            reject(new Error(d.error || 'Hash worker error'));
          }
        };
        const onError = (err: ErrorEvent) => {
          worker.removeEventListener('message', onMessage);
          worker.removeEventListener('error', onError);
          workerFailed = true;
          workerInstance = null;
          reject(new Error(err.message || 'Worker crashed'));
        };
        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', onError);
        worker.postMessage({ type: 'hash-blob', id, blob, chunkSize });
      });
    } catch {
      // Fall through to async chunked main-thread fallback
    }
  }

  const hasher = sha256.create();
  const total = blob.size;
  let offset = 0;
  while (offset < total) {
    const end = Math.min(offset + chunkSize, total);
    hasher.update(new Uint8Array(await blob.slice(offset, end).arrayBuffer()));
    offset = end;
    onProgress?.(total > 0 ? Math.min(100, Math.round((offset / total) * 100)) : 100);
    if (offset < total) await new Promise((r) => setTimeout(r, 0));
  }
  return hasher.hex().toLowerCase();
}
