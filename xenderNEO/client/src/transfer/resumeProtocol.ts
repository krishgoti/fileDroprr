export type ChunkRange = [start: number, end: number]; // inclusive [start, end]

export const ACK_INTERVAL_CHUNKS = 16;
export const ACK_INTERVAL_MS = 500;
export const DEFAULT_MAX_RETRIES = 3;
export const MAX_RANGES_PER_REQUEST = 200;
export const RESUME_MANIFEST_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Run-length encodes sorted chunk indices into compact inclusive [start, end] ranges.
 * E.g. [2, 3, 4, 8, 10, 11] -> [[2, 4], [8, 8], [10, 11]].
 */
export function encodeChunkRanges(indices: number[], maxRanges = MAX_RANGES_PER_REQUEST): ChunkRange[] {
  if (!indices.length) return [];
  const sorted = [...new Set(indices)].filter((n) => Number.isInteger(n) && n >= 0).sort((a, b) => a - b);
  if (!sorted.length) return [];

  const ranges: ChunkRange[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      ranges.push([start, end]);
      if (ranges.length >= maxRanges) return ranges;
      start = sorted[i];
      end = sorted[i];
    }
  }
  if (ranges.length < maxRanges) ranges.push([start, end]);
  return ranges;
}

/**
 * Expands inclusive [start, end] ranges back into an ordered list of chunk indices.
 */
export function decodeChunkRanges(ranges: ChunkRange[], totalChunks: number, limit = 50000): number[] {
  const result: number[] = [];
  for (const r of ranges) {
    if (!Array.isArray(r) || r.length !== 2) continue;
    const start = Math.max(0, Math.floor(r[0]));
    const end = Math.min(totalChunks - 1, Math.floor(r[1]));
    for (let i = start; i <= end && result.length < limit; i += 1) {
      result.push(i);
    }
  }
  return result;
}

export function countChunksInRanges(ranges: ChunkRange[]): number {
  let total = 0;
  for (const [s, e] of ranges) {
    if (e >= s) total += e - s + 1;
  }
  return total;
}

/**
 * Controlled exponential backoff retry budget for interrupted chunks or reconnections.
 */
export class RetryBudget {
  readonly maxRetries: number;
  private attempts = 0;

  constructor(maxRetries = DEFAULT_MAX_RETRIES) {
    this.maxRetries = Math.max(0, Math.floor(maxRetries));
  }

  get count(): number {
    return this.attempts;
  }

  get exhausted(): boolean {
    return this.attempts >= this.maxRetries;
  }

  nextDelayMs(): number | null {
    if (this.attempts >= this.maxRetries) return null;
    const delay = Math.min(800 * Math.pow(2, this.attempts), 6000);
    this.attempts += 1;
    return delay;
  }

  reset(): void {
    this.attempts = 0;
  }
}

export function isValidTransferId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(id);
}
