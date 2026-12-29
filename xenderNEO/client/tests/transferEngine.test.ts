import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  AdaptiveTransferTuner,
  CHUNK_SIZE_EXPERIMENTS,
  ChunkBitmap,
  DEFAULT_CHUNK_SIZE,
  decodeChunkFrame,
  encodeChunkFrame,
  getEffectiveChunkSize,
  getTotalChunks,
  isTransferComplete,
} from '../src/transfer/chunkConfig.ts';
import { computeStreamingSha256InWorker } from '../src/transfer/hashClient.ts';

test('chunk size negotiation respects SCTP maxMessageSize and safe fallback', () => {
  assert.deepEqual([...CHUNK_SIZE_EXPERIMENTS], [65536, 131072, 262144, 524288]);
  assert.equal(DEFAULT_CHUNK_SIZE, 131072);

  // Missing maxMessageSize -> conservative 64 KB cap for iOS Safari safety
  assert.equal(getEffectiveChunkSize(262144, undefined), 65536);
  assert.equal(getEffectiveChunkSize(524288, null), 65536);

  // Negotiated 256 KB SCTP cap -> leaves header + safety headroom
  assert.equal(getEffectiveChunkSize(524288, 262144), 262144 - 68);
  assert.equal(getEffectiveChunkSize(131072, 262144), 131072);

  // Tiny request clamps up to 16 KB minimum
  assert.equal(getEffectiveChunkSize(1024, 262144), 16384);
});

test('chunk framing encodes/decodes cleanly without aliasing across frames', () => {
  const p1 = new Uint8Array([1, 2, 3, 4, 5]);
  const p2 = new Uint8Array([9, 8, 7]);
  const f1 = encodeChunkFrame(42, p1);
  const f2 = encodeChunkFrame(43, p2);

  // Mutating original payload must not affect encoded frame
  p1[0] = 255;

  const d1 = decodeChunkFrame(f1);
  const d2 = decodeChunkFrame(f2);
  assert.ok(d1 && d2);
  assert.equal(d1.chunkIndex, 42);
  assert.deepEqual([...d1.payload], [1, 2, 3, 4, 5]);
  assert.equal(d2.chunkIndex, 43);
  assert.deepEqual([...d2.payload], [9, 8, 7]);
  assert.equal(decodeChunkFrame(new ArrayBuffer(2)), null);
});

test('ChunkBitmap tracks out-of-order chunks, dedups, and detects missing indices', () => {
  const total = getTotalChunks(10 * 1024 + 17, 1024);
  assert.equal(total, 11);

  const bm = new ChunkBitmap(total);
  assert.equal(bm.mark(10), true);
  assert.equal(bm.mark(0), true);
  assert.equal(bm.mark(10), false); // duplicate ignored
  assert.equal(bm.receivedCount, 2);
  assert.equal(bm.isComplete(), false);
  assert.deepEqual(bm.getMissingIndices(), [1, 2, 3, 4, 5, 6, 7, 8, 9]);

  for (let i = 1; i < 10; i += 1) bm.mark(i);
  assert.equal(bm.isComplete(), true);
  assert.deepEqual(bm.getMissingIndices(), []);
  assert.equal(isTransferComplete(bm.receivedCount, total, 10 * 1024 + 17, 10 * 1024 + 17), true);
  // Missing even 1 chunk or 1 byte must fail completeness check
  assert.equal(isTransferComplete(bm.receivedCount - 1, total, 10 * 1024 + 17, 10 * 1024 + 17), false);
  assert.equal(isTransferComplete(bm.receivedCount, total, 10 * 1024 + 16, 10 * 1024 + 17), false);
});

test('AdaptiveTransferTuner scales watermarks with throughput/RTT and backs off on errors', () => {
  const tuner = new AdaptiveTransferTuner(262144, 524288, true);
  const fast = tuner.recordSample(40 * 1024 * 1024, 15);
  assert.ok(fast.high >= 8 * 1024 * 1024);
  const highRtt = tuner.recordSample(2 * 1024 * 1024, 300);
  assert.equal(highRtt.high, 2 * 1024 * 1024);
  const backedOff = tuner.recordBackpressureError();
  assert.ok(backedOff.high < highRtt.high);
});

test('streaming SHA-256 matches Node crypto and detects single-byte mid-file tamper', async () => {
  const size = 9 * 1024 * 1024 + 123; // > 2 x 4 MB streaming slices
  const data = new Uint8Array(size);
  for (let i = 0; i < size; i += 97) data[i] = (i * 31) & 0xff;

  const expected = createHash('sha256').update(data).digest('hex');
  const blob = new Blob([data]);
  const actual = await computeStreamingSha256InWorker(blob, undefined, 2 * 1024 * 1024);
  assert.equal(actual, expected);

  // Flip 1 byte in the exact middle (previously invisible to 16-slice sampled hashing!)
  data[Math.floor(size / 2)] ^= 0x01;
  const tamperedDigest = await computeStreamingSha256InWorker(new Blob([data]), undefined, 2 * 1024 * 1024);
  assert.notEqual(tamperedDigest, expected);
});
