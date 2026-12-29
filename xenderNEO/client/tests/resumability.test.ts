import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  ChunkBitmap,
  decodeChunkFrame,
  encodeChunkFrame,
  getTotalChunks,
} from '../src/transfer/chunkConfig.ts';
import {
  RetryBudget,
  countChunksInRanges,
  decodeChunkRanges,
  encodeChunkRanges,
  isValidTransferId,
} from '../src/transfer/resumeProtocol.ts';
import {
  canTransitionState,
  isResumableState,
  isTerminalState,
  transitionState,
  type TransferLifecycleState,
} from '../src/transfer/transferState.ts';

test('all 11 transfer lifecycle states enforce valid transitions', () => {
  const states: TransferLifecycleState[] = [
    'CREATED', 'CONNECTING', 'WAITING_FOR_APPROVAL', 'TRANSFERRING', 'PAUSED',
    'INTERRUPTED', 'RESUMING', 'VERIFYING', 'COMPLETED', 'FAILED', 'CANCELLED',
  ];
  assert.equal(states.length, 11);

  assert.equal(transitionState('CREATED', 'CONNECTING'), 'CONNECTING');
  assert.equal(transitionState('CONNECTING', 'WAITING_FOR_APPROVAL'), 'WAITING_FOR_APPROVAL');
  assert.equal(transitionState('WAITING_FOR_APPROVAL', 'TRANSFERRING'), 'TRANSFERRING');
  assert.equal(transitionState('TRANSFERRING', 'INTERRUPTED'), 'INTERRUPTED');
  assert.equal(transitionState('INTERRUPTED', 'RESUMING'), 'RESUMING');
  assert.equal(transitionState('RESUMING', 'VERIFYING'), 'VERIFYING');
  assert.equal(transitionState('VERIFYING', 'COMPLETED'), 'COMPLETED');

  // Terminal states cannot transition elsewhere
  assert.equal(isTerminalState('COMPLETED'), true);
  assert.equal(isTerminalState('CANCELLED'), true);
  assert.equal(canTransitionState('COMPLETED', 'TRANSFERRING'), false);
  assert.equal(canTransitionState('CANCELLED', 'RESUMING'), false);
  assert.throws(() => transitionState('CREATED', 'COMPLETED'));
  assert.throws(() => transitionState('COMPLETED', 'FAILED'));

  assert.equal(isResumableState('PAUSED'), true);
  assert.equal(isResumableState('INTERRUPTED'), true);
  assert.equal(isResumableState('FAILED'), true);
  assert.equal(isResumableState('COMPLETED'), false);
});

test('ChunkBitmap base64 serialization round-trips accurately', () => {
  const bm = new ChunkBitmap(130);
  for (let i = 0; i < 130; i += 3) bm.mark(i);
  const b64 = bm.toBase64();
  const restored = ChunkBitmap.fromBase64(130, b64);
  assert.equal(restored.receivedCount, bm.receivedCount);
  assert.deepEqual(restored.getAllMissingIndices(), bm.getAllMissingIndices());
});

test('missing chunk range RLE encode/decode compacts gaps accurately', () => {
  const missing = [2, 3, 4, 5, 10, 11, 19, 40, 41, 42];
  const ranges = encodeChunkRanges(missing);
  assert.deepEqual(ranges, [[2, 5], [10, 11], [19, 19], [40, 42]]);
  assert.equal(countChunksInRanges(ranges), missing.length);
  assert.deepEqual(decodeChunkRanges(ranges, 50), missing);
  assert.equal(isValidTransferId('txr-abcd1234-ef56'), true);
  assert.equal(isValidTransferId('../evil'), false);
});

test('RetryBudget applies exponential backoff and respects max retries', () => {
  const budget = new RetryBudget(3);
  assert.equal(budget.exhausted, false);
  const d1 = budget.nextDelayMs();
  const d2 = budget.nextDelayMs();
  const d3 = budget.nextDelayMs();
  const d4 = budget.nextDelayMs();
  assert.ok(d1 !== null && d2 !== null && d3 !== null && d2 > d1 && d3 > d2);
  assert.equal(d4, null);
  assert.equal(budget.exhausted, true);
  budget.reset();
  assert.equal(budget.exhausted, false);
});

test('end-to-end missing-chunk recovery reassembles exact SHA-256 without resending full file', () => {
  const chunkSize = 1024;
  const totalBytes = 100 * chunkSize + 321;
  const totalChunks = getTotalChunks(totalBytes, chunkSize);
  const original = new Uint8Array(totalBytes);
  for (let i = 0; i < totalBytes; i += 1) original[i] = (i * 17 + 3) & 0xff;
  const expectedHash = createHash('sha256').update(original).digest('hex');

  // Simulate dropped chunks across 2 gaps
  const dropped = new Set([12, 13, 14, 55, 56, 57, 100]);
  const received = new Map<number, Uint8Array>();
  const bitmap = new ChunkBitmap(totalChunks);

  // Initial pass
  for (let i = 0; i < totalChunks; i += 1) {
    if (dropped.has(i)) continue;
    const frame = encodeChunkFrame(i, original.subarray(i * chunkSize, Math.min((i + 1) * chunkSize, totalBytes)));
    const dec = decodeChunkFrame(frame)!;
    if (bitmap.mark(dec.chunkIndex)) received.set(dec.chunkIndex, dec.payload);
  }
  assert.equal(bitmap.isComplete(), false);

  // Request ONLY missing ranges
  const missingRanges = encodeChunkRanges(bitmap.getAllMissingIndices());
  assert.deepEqual(missingRanges, [[12, 14], [55, 57], [100, 100]]);
  const toResend = decodeChunkRanges(missingRanges, totalChunks);
  assert.equal(toResend.length, dropped.size);

  // Resend only missing chunks
  for (const idx of toResend) {
    const frame = encodeChunkFrame(idx, original.subarray(idx * chunkSize, Math.min((idx + 1) * chunkSize, totalBytes)));
    const dec = decodeChunkFrame(frame)!;
    if (bitmap.mark(dec.chunkIndex)) received.set(dec.chunkIndex, dec.payload);
  }
  assert.equal(bitmap.isComplete(), true);

  // Reassemble and verify full SHA-256
  const assembled = new Uint8Array(totalBytes);
  for (let i = 0; i < totalChunks; i += 1) assembled.set(received.get(i)!, i * chunkSize);
  assert.equal(createHash('sha256').update(assembled).digest('hex'), expectedHash);
});
