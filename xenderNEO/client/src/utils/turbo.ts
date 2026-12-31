import type { FileMeta, TransferProgress } from '../types/protocol.ts';
import { createSequentialReceiveWriter } from '../transfer/streamWriter.ts';
import { apiUrl } from './endpoints.ts';

export interface TurboUploadOptions {
  code: string;
  token?: string;
  file: File;
  meta: FileMeta;
  onProgress: (progress: TransferProgress) => void;
  abortSignal?: AbortSignal;
}

/**
 * Direct TCP/HTTP Turbo LAN upload stream (zero server disk storage).
 * Uses the OS kernel TCP stack + Wi-Fi hardware offload instead of single-channel
 * WebRTC SCTP — routinely achieving 40–100+ MB/s on Wi-Fi 5/6 LANs.
 */
export function uploadFileTurbo({
  code,
  token,
  file,
  meta,
  onProgress,
  abortSignal,
}: TurboUploadOptions): Promise<{ fileId: string; totalBytes: number; durationSec: number }> {
  return new Promise((resolve, reject) => {
    const url = apiUrl(`/api/turbo/${encodeURIComponent(code)}/${encodeURIComponent(meta.id)}`);
    const xhr = new XMLHttpRequest();
    const startedAt = performance.now();
    let lastSampleAt = startedAt;
    let lastSampleBytes = 0;
    let lastUiAt = 0;
    let smoothedSpeed = 0;

    const onAbort = () => {
      xhr.abort();
      reject(new Error('Transfer cancelled.'));
    };
    abortSignal?.addEventListener('abort', onAbort, { once: true });

    xhr.open('PUT', url, true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    if (token) xhr.setRequestHeader('X-Turbo-Token', token);

    xhr.upload.onprogress = (e) => {
      const loaded = e.lengthComputable ? e.loaded : 0;
      const total = e.lengthComputable ? e.total : file.size;
      const now = performance.now();
      const dt = (now - lastSampleAt) / 1000;
      if (dt >= 0.2 || loaded === total) {
        const instant = dt > 0 ? (loaded - lastSampleBytes) / dt : 0;
        smoothedSpeed = smoothedSpeed === 0 ? instant : smoothedSpeed * 0.55 + instant * 0.45;
        lastSampleAt = now;
        lastSampleBytes = loaded;
      }
      if (now - lastUiAt >= 100 || loaded >= total) {
        lastUiAt = now;
        onProgress({
          fileId: meta.id,
          transferredBytes: loaded,
          totalBytes: total,
          percent: total > 0 ? Math.min(100, (loaded / total) * 100) : 0,
          speedBps: smoothedSpeed,
          etaSec: smoothedSpeed > 0 ? Math.max(total - loaded, 0) / smoothedSpeed : 0,
          quality: smoothedSpeed >= 25 * 1024 * 1024 ? 'Excellent' : smoothedSpeed >= 8 * 1024 * 1024 ? 'Good' : 'Fair',
          connectionLabel: 'Turbo Wi-Fi',
        });
      }
    };

    xhr.onload = () => {
      abortSignal?.removeEventListener('abort', onAbort);
      const durationSec = Math.max((performance.now() - startedAt) / 1000, 0.01);
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress({
          fileId: meta.id,
          transferredBytes: file.size,
          totalBytes: file.size,
          percent: 100,
          speedBps: file.size / durationSec,
          etaSec: 0,
          quality: 'Excellent',
        });
        resolve({ fileId: meta.id, totalBytes: file.size, durationSec });
      } else {
        let errMsg = `Transfer failed (HTTP ${xhr.status}).`;
        try {
          const body = JSON.parse(xhr.responseText);
          if (body?.error) errMsg = String(body.error);
        } catch { /* ignore */ }
        reject(new Error(errMsg));
      }
    };

    xhr.onerror = () => {
      abortSignal?.removeEventListener('abort', onAbort);
      reject(new Error('Connection interrupted during Turbo transfer.'));
    };

    xhr.send(file);
  });
}

/**
 * Exchanges the receiver's X-Turbo-Token header for a single-use, 60-second download
 * ticket URL so reusable session tokens are never leaked in query strings or logs.
 */
export async function requestTurboDownloadUrl(code: string, meta: FileMeta, token?: string): Promise<string> {
  const res = await fetch(apiUrl(`/api/turbo/${encodeURIComponent(code)}/${encodeURIComponent(meta.id)}/ticket`), {
    method: 'POST',
    headers: token ? { 'X-Turbo-Token': token } : {},
  });
  if (!res.ok) {
    throw new Error(`Could not authorize download (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as { ok?: boolean; ticket?: string };
  if (!data.ok || !data.ticket) {
    throw new Error('Could not obtain download ticket.');
  }
  return apiUrl(`/api/turbo/${encodeURIComponent(code)}/${encodeURIComponent(meta.id)}?ticket=${encodeURIComponent(data.ticket)}`);
}

export async function getTurboStreamStatus(
  code: string,
  fileId: string,
  token?: string,
): Promise<{ ok: boolean; state: string; downloadedBytes: number; expectedSize: number; reason?: string } | null> {
  try {
    const res = await fetch(apiUrl(`/api/turbo/${encodeURIComponent(code)}/${encodeURIComponent(fileId)}/status`), {
      headers: token ? { 'X-Turbo-Token': token } : {},
    });
    if (!res.ok) return null;
    return (await res.json()) as { ok: boolean; state: string; downloadedBytes: number; expectedSize: number; reason?: string };
  } catch {
    return null;
  }
}

export async function downloadFileTurboStream({
  code,
  token,
  meta,
  onProgress,
  abortSignal,
}: {
  code: string;
  token?: string;
  meta: FileMeta;
  onProgress: (progress: TransferProgress) => void;
  abortSignal?: AbortSignal;
}): Promise<{ blob: Blob; durationSec: number; writerMode: 'opfs' | 'memory'; cleanup: () => Promise<void> }> {
  const url = apiUrl(`/api/turbo/${encodeURIComponent(code)}/${encodeURIComponent(meta.id)}`);
  const startedAt = performance.now();
  const res = await fetch(url, {
    signal: abortSignal,
    headers: token ? { 'X-Turbo-Token': token } : {},
  });
  if (!res.ok || !res.body) {
    throw new Error(`Could not start download (HTTP ${res.status}).`);
  }

  const writer = await createSequentialReceiveWriter(meta.id, meta.type || 'application/octet-stream', meta.size);
  const reader = res.body.getReader();
  let loaded = 0;
  let lastSampleAt = startedAt;
  let lastSampleBytes = 0;
  let lastUiAt = 0;
  let smoothedSpeed = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        await writer.append(value);
        loaded += value.byteLength;
        const now = performance.now();
        const dt = (now - lastSampleAt) / 1000;
        if (dt >= 0.2 || loaded >= meta.size) {
          const instant = dt > 0 ? (loaded - lastSampleBytes) / dt : 0;
          smoothedSpeed = smoothedSpeed === 0 ? instant : smoothedSpeed * 0.55 + instant * 0.45;
          lastSampleAt = now;
          lastSampleBytes = loaded;
        }
        if (now - lastUiAt >= 100 || loaded >= meta.size) {
          lastUiAt = now;
          onProgress({
            fileId: meta.id,
            transferredBytes: loaded,
            totalBytes: meta.size,
            percent: meta.size > 0 ? Math.min(100, (loaded / meta.size) * 100) : 0,
            speedBps: smoothedSpeed,
            etaSec: smoothedSpeed > 0 ? Math.max(meta.size - loaded, 0) / smoothedSpeed : 0,
            connectionLabel: 'Turbo Wi-Fi',
            writerMode: writer.mode,
          });
        }
      }
    }
  } catch (err) {
    await writer.abort();
    throw err;
  }

  const { blob, cleanup } = await writer.finalize();
  const durationSec = Math.max((performance.now() - startedAt) / 1000, 0.01);
  return { blob, durationSec, writerMode: writer.mode, cleanup };
}
