import { sha256 } from 'js-sha256';
import { computeStreamingSha256InWorker } from '../transfer/hashClient.ts';

export const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB (matches Spring Boot)
export const CODE_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

export function sanitizeFilename(rawName: string): string {
  if (typeof rawName !== 'string') return 'unnamed-file';
  const base = rawName.split(/[\\/]/).pop() || 'unnamed-file';
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').replace(/^\.+/, '_').trim();
  if (!cleaned) return 'unnamed-file';
  return cleaned.length > 200 ? cleaned.slice(0, 200) : cleaned;
}

export function safeRandomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  return `neo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function validateSelectedFile(file: File | null | undefined): { valid: boolean; error?: string } {
  if (!file) return { valid: false, error: 'No file selected.' };
  if (typeof file.size !== 'number' || file.size <= 0) return { valid: false, error: 'Empty files (0 bytes) cannot be transferred.' };
  if (file.size > MAX_FILE_SIZE_BYTES) return { valid: false, error: `File exceeds the ${formatBytes(MAX_FILE_SIZE_BYTES)} limit.` };
  return { valid: true };
}

export interface StreamingHasher { update(chunk: ArrayBuffer | ArrayBufferView): void; digest(): string; }

export function createStreamingSha256(): StreamingHasher {
  const hasher = sha256.create();
  return {
    update(chunk) {
      if (chunk instanceof ArrayBuffer) hasher.update(new Uint8Array(chunk));
      else if (ArrayBuffer.isView(chunk)) hasher.update(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    },
    digest() { return hasher.hex().toLowerCase(); },
  };
}

export function isWebCryptoSubtleAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.crypto && window.crypto.subtle);
}

// Keep threshold exported for callers; full SHA-256 now runs off-thread in a Web Worker!
export const FAST_VERIFY_THRESHOLD_BYTES = 64 * 1024 * 1024;

/**
 * Full streaming SHA-256 verification without freezing the UI or loading large files into RAM:
 * - Small files (<= 32 MB) on HTTPS/localhost use hardware Web Crypto digest.
 * - All other sizes (and plain HTTP LAN origins) stream 4 MB slices through a dedicated Web Worker.
 * Every byte of the file is verified (no silent skipping of middle bytes).
 */
export async function computeFileSha256(file: Blob, onProgress?: (percent: number) => void): Promise<string> {
  onProgress?.(5);

  if (file.size <= 32 * 1024 * 1024 && isWebCryptoSubtleAvailable()) {
    try {
      const digest = await window.crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      onProgress?.(100);
      return hex;
    } catch { /* fall through to Web Worker */ }
  }

  return computeStreamingSha256InWorker(file, onProgress);
}

export function isSampledVerifyFile(_sizeBytes: number): boolean {
  // Stage 2 upgrades verification to full streaming SHA-256 via Web Worker
  return false;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  return `${value >= 100 || i === 0 ? value.toFixed(0) : value.toFixed(value >= 10 ? 1 : 2)} ${units[i]}`;
}

export function formatSpeed(bps: number): string { return !Number.isFinite(bps) || bps <= 0 ? '0 KB/s' : `${formatBytes(bps)}/s`; }

export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '--';
  if (seconds < 1) return '< 1s';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return m === 0 ? `${s}s` : `${m}m ${s.toString().padStart(2, '0')}s`;
}

export function formatPairingCode(code: string): string {
  if (!code) return '';
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.length <= 3 ? clean : `${clean.slice(0, 3)} ${clean.slice(3, 6)}`;
}

export function normalizePairingCodeInput(value: string | null | undefined): string {
  return String(value || '').toUpperCase().replace(/[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g, '').slice(0, 6);
}
