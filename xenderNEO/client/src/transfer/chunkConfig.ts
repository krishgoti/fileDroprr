export const CHUNK_SIZE_EXPERIMENTS = [
  64 * 1024,  // 64 KB — universally safe baseline (iOS Safari / restrictive SCTP)
  128 * 1024, // 128 KB — balanced cross-browser default
  256 * 1024, // 256 KB — high throughput on Chrome/Edge LAN
  512 * 1024, // 512 KB — experimental peak throughput (requires peer maxMessageSize support)
] as const;

export const DEFAULT_CHUNK_SIZE = 128 * 1024;
export const SAFE_MIN_CHUNK_SIZE = 16 * 1024;
export const SAFE_FALLBACK_MAX_CHUNK_SIZE = 64 * 1024;
export const CHUNK_HEADER_BYTES = 4; // uint32 big-endian chunk index
export const READ_AHEAD_BLOCK_SIZE = 4 * 1024 * 1024; // 4 MB disk read-ahead block (memory-safe)
export const BASE_LOW_WATERMARK = 1 * 1024 * 1024;    // 1 MB refill trigger
export const BASE_HIGH_WATERMARK = 4 * 1024 * 1024;   // 4 MB initial flight window
export const MAX_HIGH_WATERMARK = 12 * 1024 * 1024;   // 12 MB ceiling on fast links

export interface Watermarks {
  low: number;
  high: number;
}

/**
 * Resolves a safe SCTP payload size bounded by the remote peer's negotiated maxMessageSize.
 * Falls back conservatively to 64 KB when maxMessageSize is unavailable (e.g. older iOS WebKit).
 */
export function getEffectiveChunkSize(
  requested: number,
  maxSctpMessageSize?: number | null,
): number {
  const safeRequested = Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : DEFAULT_CHUNK_SIZE;
  if (typeof maxSctpMessageSize === 'number' && Number.isFinite(maxSctpMessageSize) && maxSctpMessageSize > 1024) {
    const sctpCap = Math.floor(maxSctpMessageSize) - CHUNK_HEADER_BYTES - 64;
    return Math.max(SAFE_MIN_CHUNK_SIZE, Math.min(safeRequested, sctpCap));
  }
  return Math.max(SAFE_MIN_CHUNK_SIZE, Math.min(safeRequested, SAFE_FALLBACK_MAX_CHUNK_SIZE));
}

export function getTotalChunks(totalBytes: number, chunkSize: number): number {
  if (totalBytes <= 0 || chunkSize <= 0) return 0;
  return Math.ceil(totalBytes / chunkSize);
}

/**
 * Encodes a chunk header + payload into an exact-sized, non-aliased ArrayBuffer
 * so RTCDataChannel.send() never reads mutated bytes across retries or loops.
 */
export function encodeChunkFrame(chunkIndex: number, payload: Uint8Array): ArrayBuffer {
  const frame = new Uint8Array(CHUNK_HEADER_BYTES + payload.byteLength);
  new DataView(frame.buffer).setUint32(0, chunkIndex >>> 0, false);
  frame.set(payload, CHUNK_HEADER_BYTES);
  return frame.buffer;
}

export interface DecodedChunkFrame {
  chunkIndex: number;
  payload: Uint8Array;
}

export function decodeChunkFrame(buffer: ArrayBuffer): DecodedChunkFrame | null {
  if (!buffer || buffer.byteLength < CHUNK_HEADER_BYTES) return null;
  const view = new DataView(buffer);
  const chunkIndex = view.getUint32(0, false);
  const payload = new Uint8Array(buffer, CHUNK_HEADER_BYTES);
  return { chunkIndex, payload };
}

/**
 * Compact bitset tracking received chunk indices.
 * Uses only ~1.3 KB for a 1.34 GB file with 128 KB chunks.
 */
export class ChunkBitmap {
  private readonly bits: Uint8Array;
  readonly totalChunks: number;
  private count = 0;

  constructor(totalChunks: number) {
    this.totalChunks = Math.max(0, totalChunks);
    this.bits = new Uint8Array(Math.ceil(this.totalChunks / 8));
  }

  has(index: number): boolean {
    if (index < 0 || index >= this.totalChunks) return false;
    return (this.bits[index >>> 3] & (1 << (index & 7))) !== 0;
  }

  mark(index: number): boolean {
    if (index < 0 || index >= this.totalChunks) return false;
    const byteIdx = index >>> 3;
    const mask = 1 << (index & 7);
    if ((this.bits[byteIdx] & mask) !== 0) return false;
    this.bits[byteIdx] |= mask;
    this.count += 1;
    return true;
  }

  get receivedCount(): number {
    return this.count;
  }

  isComplete(): boolean {
    return this.totalChunks > 0 && this.count === this.totalChunks;
  }

  getMissingIndices(limit = 256): number[] {
    const missing: number[] = [];
    for (let i = 0; i < this.totalChunks && missing.length < limit; i += 1) {
      if (!this.has(i)) missing.push(i);
    }
    return missing;
  }

  getAllMissingIndices(limit = 50000): number[] {
    return this.getMissingIndices(limit);
  }

  toBytes(): Uint8Array {
    return this.bits.slice();
  }

  static fromBytes(totalChunks: number, bytes: Uint8Array): ChunkBitmap {
    const bm = new ChunkBitmap(totalChunks);
    const len = Math.min(bm.bits.length, bytes.length);
    for (let i = 0; i < len; i += 1) bm.bits[i] = bytes[i];
    let c = 0;
    for (let i = 0; i < bm.totalChunks; i += 1) {
      if (bm.has(i)) c += 1;
    }
    bm.count = c;
    return bm;
  }

  toBase64(): string {
    let bin = '';
    for (let i = 0; i < this.bits.length; i += 1) bin += String.fromCharCode(this.bits[i]);
    return typeof btoa === 'function' ? btoa(bin) : Buffer.from(this.bits).toString('base64');
  }

  static fromBase64(totalChunks: number, b64: string): ChunkBitmap {
    if (!b64) return new ChunkBitmap(totalChunks);
    try {
      const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      return ChunkBitmap.fromBytes(totalChunks, bytes);
    } catch {
      return new ChunkBitmap(totalChunks);
    }
  }
}

export function isTransferComplete(
  receivedChunks: number,
  expectedChunks: number,
  receivedBytes: number,
  expectedBytes: number,
): boolean {
  if (expectedChunks <= 0 || expectedBytes <= 0) return false;
  return receivedChunks === expectedChunks && receivedBytes === expectedBytes;
}

/**
 * Adaptive watermark controller that scales the WebRTC flight window based on
 * observed throughput, RTT, and send-error pressure while respecting the peer SCTP cap.
 */
export class AdaptiveTransferTuner {
  private highWatermark: number;
  private lowWatermark: number;
  private readonly effectiveChunkSize: number;
  private readonly enabled: boolean;

  constructor(requestedChunkSize: number, maxSctpMessageSize: number | null | undefined, enabled: boolean) {
    this.effectiveChunkSize = getEffectiveChunkSize(requestedChunkSize, maxSctpMessageSize);
    this.enabled = enabled;
    this.lowWatermark = BASE_LOW_WATERMARK;
    this.highWatermark = BASE_HIGH_WATERMARK;
  }

  get chunkSize(): number {
    return this.effectiveChunkSize;
  }

  get watermarks(): Watermarks {
    return { low: this.lowWatermark, high: this.highWatermark };
  }

  recordSample(speedBps: number, rttMs?: number | null): Watermarks {
    if (!this.enabled) return this.watermarks;
    // Scale flight window toward ~250ms bandwidth-delay product, bounded safely to [2 MB, 12 MB]
    const bdpBytes = rttMs && rttMs > 0 ? speedBps * (Math.min(rttMs, 250) / 1000) * 2.5 : speedBps * 0.25;
    if (speedBps > 20 * 1024 * 1024) {
      this.highWatermark = Math.min(MAX_HIGH_WATERMARK, Math.max(8 * 1024 * 1024, Math.round(bdpBytes)));
      this.lowWatermark = Math.round(this.highWatermark * 0.25);
    } else if (speedBps > 5 * 1024 * 1024) {
      this.highWatermark = Math.min(8 * 1024 * 1024, Math.max(4 * 1024 * 1024, Math.round(bdpBytes)));
      this.lowWatermark = Math.round(this.highWatermark * 0.25);
    } else if (rttMs && rttMs > 200) {
      this.highWatermark = 2 * 1024 * 1024;
      this.lowWatermark = 512 * 1024;
    } else {
      this.highWatermark = BASE_HIGH_WATERMARK;
      this.lowWatermark = BASE_LOW_WATERMARK;
    }
    return this.watermarks;
  }

  recordBackpressureError(): Watermarks {
    this.highWatermark = Math.max(1024 * 1024, Math.round(this.highWatermark * 0.6));
    this.lowWatermark = Math.max(256 * 1024, Math.round(this.highWatermark * 0.25));
    return this.watermarks;
  }
}
