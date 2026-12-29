import type { FileMeta, TransferProgress } from '../types/protocol.ts';
import {
  AdaptiveTransferTuner,
  CHUNK_SIZE_EXPERIMENTS,
  DEFAULT_CHUNK_SIZE,
  READ_AHEAD_BLOCK_SIZE,
  encodeChunkFrame,
  getTotalChunks,
} from '../transfer/chunkConfig.ts';

export { CHUNK_SIZE_EXPERIMENTS, DEFAULT_CHUNK_SIZE };

const UI_PROGRESS_INTERVAL_MS = 100; // Throttle React re-renders to ~10 Hz

export interface PeerConnectionOptions {
  iceServers?: RTCIceServer[];
  iceTransportPolicy?: RTCIceTransportPolicy;
  onIceConnectionStateChange?: (state: RTCIceConnectionState) => void;
}

export function shouldAttemptIceRestart(
  iceState: RTCIceConnectionState,
  restartAttempts: number,
  maxRestarts = 2,
): boolean {
  return (iceState === 'disconnected' || iceState === 'failed') && restartAttempts < maxRestarts;
}

export function createPeerConnection(
  onIceCandidate: (candidate: RTCIceCandidate) => void,
  onConnectionStateChange: (state: RTCPeerConnectionState) => void,
  iceServersOrOpts: RTCIceServer[] | PeerConnectionOptions = [],
): RTCPeerConnection {
  const opts: PeerConnectionOptions = Array.isArray(iceServersOrOpts)
    ? { iceServers: iceServersOrOpts }
    : iceServersOrOpts;
  const pc = new RTCPeerConnection({
    iceServers: opts.iceServers || [],
    iceTransportPolicy: opts.iceTransportPolicy || 'all',
    iceCandidatePoolSize: 4,
  });
  pc.onicecandidate = (e) => { if (e.candidate) onIceCandidate(e.candidate); };
  pc.onconnectionstatechange = () => onConnectionStateChange(pc.connectionState);
  if (opts.onIceConnectionStateChange) {
    pc.oniceconnectionstatechange = () => opts.onIceConnectionStateChange?.(pc.iceConnectionState);
  }
  return pc;
}

export function sendControlMessage(channel: RTCDataChannel, payload: Record<string, unknown>): void {
  if (!channel || channel.readyState !== 'open') throw new Error('Direct connection is not open.');
  channel.send(JSON.stringify(payload));
}

function waitForBufferDrain(
  channel: RTCDataChannel,
  lowThreshold: number,
  abortSignal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (abortSignal?.aborted) return reject(new Error('Transfer cancelled.'));
    if (channel.readyState !== 'open') return reject(new Error('Connection closed during transfer.'));
    if (channel.bufferedAmount <= lowThreshold) return resolve();
    const cleanup = () => {
      channel.removeEventListener('bufferedamountlow', onLow);
      channel.removeEventListener('close', onClose);
      abortSignal?.removeEventListener('abort', onAbort);
    };
    const onLow = () => { cleanup(); resolve(); };
    const onClose = () => { cleanup(); reject(new Error('Connection closed during transfer.')); };
    const onAbort = () => { cleanup(); reject(new Error('Transfer cancelled.')); };
    channel.bufferedAmountLowThreshold = lowThreshold;
    channel.addEventListener('bufferedamountlow', onLow);
    channel.addEventListener('close', onClose);
    abortSignal?.addEventListener('abort', onAbort);
  });
}

function waitWhilePaused(isPaused: () => boolean, abortSignal?: AbortSignal): Promise<void> {
  if (!isPaused()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new Error('Transfer cancelled.'));
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    const check = () => {
      if (abortSignal?.aborted) return;
      if (!isPaused()) { abortSignal?.removeEventListener('abort', onAbort); resolve(); return; }
      setTimeout(check, 80);
    };
    check();
  });
}

export interface StreamFileOptions {
  pc?: RTCPeerConnection | null;
  channel: RTCDataChannel;
  transferId?: string;
  fileId: string;
  file: File;
  sha256: string;
  verifyMode?: 'full' | 'sampled' | 'none';
  metadata: FileMeta;
  chunkSize?: number;
  adaptiveChunks?: boolean;
  startOffset?: number;
  totalFilesInBatch?: number;
  fileIndexInBatch?: number;
  isPaused: () => boolean;
  getRttMs?: () => number | null;
  getConnectionLabel?: () => string | undefined;
  onProgress?: (progress: TransferProgress) => void;
  abortSignal?: AbortSignal;
}

/**
 * Configurable, memory-safe WebRTC file streamer:
 * - Reads 4 MB blocks from disk at a time (never loads entire file into RAM)
 * - Caps chunk payload to peer's negotiated SCTP maxMessageSize (64 KB safe fallback)
 * - Uses non-aliased ArrayBuffer frames per chunk (fixes reusable-buffer retry hazard)
 * - Applies adaptive bufferedamountlow backpressure tuned by live throughput & RTT
 * - Throttles UI progress updates to ~10 Hz
 */
export async function streamFileOverDataChannel({
  pc = null,
  channel,
  transferId,
  fileId,
  file,
  sha256,
  verifyMode = 'full',
  metadata,
  chunkSize: requestedChunkSize = DEFAULT_CHUNK_SIZE,
  adaptiveChunks = true,
  startOffset = 0,
  totalFilesInBatch = 1,
  fileIndexInBatch = 0,
  isPaused,
  getRttMs,
  getConnectionLabel,
  onProgress,
  abortSignal,
}: StreamFileOptions): Promise<{ fileId: string; totalBytes: number; durationSec: number; chunkSize: number }> {
  const tuner = new AdaptiveTransferTuner(requestedChunkSize, pc?.sctp?.maxMessageSize, adaptiveChunks);
  const chunkSize = tuner.chunkSize;
  const totalBytes = file.size;
  const totalChunks = getTotalChunks(totalBytes, chunkSize);
  let sentBytes = startOffset;
  let chunkIndex = Math.floor(startOffset / chunkSize);
  const startedAt = performance.now();
  let lastSpeedSampleAt = startedAt;
  let lastSampleBytes = startOffset;
  let lastUiUpdateAt = 0;
  let smoothedSpeed = 0;

  if (startOffset === 0) {
    sendControlMessage(channel, {
      type: 'transfer-start',
      transferId,
      fileId,
      chunkSize,
      totalChunks,
      verifyMode,
      totalFilesInBatch,
      fileIndexInBatch,
      metadata: {
        id: fileId,
        name: metadata.name,
        relativePath: metadata.relativePath || metadata.name,
        size: totalBytes,
        type: metadata.type || 'application/octet-stream',
        sha256,
      },
    });
  }

  while (sentBytes < totalBytes) {
    if (abortSignal?.aborted) {
      try { sendControlMessage(channel, { type: 'transfer-cancel', fileId, reason: 'sender-cancelled' }); } catch { /* ignore */ }
      throw new Error('Transfer cancelled.');
    }

    const blockEnd = Math.min(sentBytes + READ_AHEAD_BLOCK_SIZE, totalBytes);
    const blockBytes = new Uint8Array(await file.slice(sentBytes, blockEnd).arrayBuffer());
    let blockOffset = 0;

    while (blockOffset < blockBytes.byteLength) {
      if (abortSignal?.aborted) {
        try { sendControlMessage(channel, { type: 'transfer-cancel', fileId, reason: 'sender-cancelled' }); } catch { /* ignore */ }
        throw new Error('Transfer cancelled.');
      }
      if (isPaused()) {
        await waitWhilePaused(isPaused, abortSignal);
        lastSpeedSampleAt = performance.now();
        lastSampleBytes = sentBytes;
      }
      if (channel.readyState !== 'open') throw new Error('Connection lost while sending file.');

      const { low, high } = tuner.watermarks;
      if (channel.bufferedAmount > high) {
        await waitForBufferDrain(channel, low, abortSignal);
      }

      const sliceLen = Math.min(chunkSize, blockBytes.byteLength - blockOffset);
      const frameBuffer = encodeChunkFrame(chunkIndex, blockBytes.subarray(blockOffset, blockOffset + sliceLen));

      let sent = false;
      let attempts = 0;
      while (!sent && attempts < 4) {
        try {
          channel.send(frameBuffer);
          sent = true;
        } catch (err) {
          attempts += 1;
          const next = tuner.recordBackpressureError();
          if (attempts >= 4) throw err;
          await waitForBufferDrain(channel, next.low, abortSignal).catch(() => {});
          await new Promise((r) => setTimeout(r, 60 * attempts));
        }
      }

      blockOffset += sliceLen;
      sentBytes += sliceLen;
      chunkIndex += 1;

      const now = performance.now();
      const dt = (now - lastSpeedSampleAt) / 1000;
      if (dt >= 0.25 || sentBytes === totalBytes) {
        const instant = dt > 0 ? (sentBytes - lastSampleBytes) / dt : 0;
        smoothedSpeed = smoothedSpeed === 0 ? instant : smoothedSpeed * 0.6 + instant * 0.4;
        tuner.recordSample(smoothedSpeed, getRttMs?.());
        lastSpeedSampleAt = now;
        lastSampleBytes = sentBytes;
      }

      if (onProgress && (now - lastUiUpdateAt >= UI_PROGRESS_INTERVAL_MS || sentBytes === totalBytes)) {
        lastUiUpdateAt = now;
        const remaining = Math.max(totalBytes - sentBytes, 0);
        const rttMs = getRttMs?.() ?? null;
        onProgress({
          fileId,
          transferredBytes: sentBytes,
          totalBytes,
          chunkIndex,
          totalChunks,
          percent: Math.min(100, (sentBytes / totalBytes) * 100),
          speedBps: smoothedSpeed,
          etaSec: smoothedSpeed > 0 ? remaining / smoothedSpeed : 0,
          quality: smoothedSpeed >= 8 * 1024 * 1024 ? 'Excellent' : smoothedSpeed >= 2 * 1024 * 1024 ? 'Good' : 'Fair',
          connectionLabel: getConnectionLabel?.(),
          rttMs,
        });
      }
    }
  }

  sendControlMessage(channel, {
    type: 'transfer-complete',
    transferId,
    fileId,
    totalBytes,
    totalChunks,
    chunkSize,
    sha256,
    verifyMode,
    isLastInBatch: fileIndexInBatch >= totalFilesInBatch - 1,
  });
  return {
    fileId,
    totalBytes,
    durationSec: Math.max((performance.now() - startedAt) / 1000, 0.01),
    chunkSize,
  };
}

export interface SendMissingChunksOptions {
  channel: RTCDataChannel;
  transferId: string;
  fileId: string;
  file: File;
  chunkSize: number;
  chunkIndices: number[];
  sha256: string;
  verifyMode?: 'full' | 'sampled' | 'none';
  totalFilesInBatch?: number;
  fileIndexInBatch?: number;
  isPaused: () => boolean;
  onProgress?: (progress: TransferProgress) => void;
  abortSignal?: AbortSignal;
}

/**
 * Retransmits ONLY the requested missing chunk indices during transfer recovery/resume.
 */
export async function sendMissingChunksOverDataChannel({
  channel,
  transferId,
  fileId,
  file,
  chunkSize,
  chunkIndices,
  sha256,
  verifyMode = 'full',
  totalFilesInBatch = 1,
  fileIndexInBatch = 0,
  isPaused,
  onProgress,
  abortSignal,
}: SendMissingChunksOptions): Promise<{ resentCount: number; durationSec: number }> {
  const totalBytes = file.size;
  const totalChunks = getTotalChunks(totalBytes, chunkSize);
  const startedAt = performance.now();
  let resentCount = 0;

  for (const idx of chunkIndices) {
    if (abortSignal?.aborted) throw new Error('Transfer cancelled.');
    if (isPaused()) await waitWhilePaused(isPaused, abortSignal);
    if (channel.readyState !== 'open') throw new Error('Connection lost during resume.');
    if (channel.bufferedAmount > 4 * 1024 * 1024) {
      await waitForBufferDrain(channel, 1024 * 1024, abortSignal);
    }
    const start = idx * chunkSize;
    if (start >= totalBytes) continue;
    const end = Math.min(start + chunkSize, totalBytes);
    const bytes = new Uint8Array(await file.slice(start, end).arrayBuffer());
    channel.send(encodeChunkFrame(idx, bytes));
    resentCount += 1;

    if (onProgress && (resentCount % 8 === 0 || resentCount === chunkIndices.length)) {
      const elapsed = Math.max((performance.now() - startedAt) / 1000, 0.05);
      const speedBps = (resentCount * chunkSize) / elapsed;
      onProgress({
        fileId,
        transferredBytes: Math.min(totalBytes, (totalChunks - chunkIndices.length + resentCount) * chunkSize),
        totalBytes,
        chunkIndex: resentCount,
        totalChunks: chunkIndices.length,
        percent: Math.min(99.5, ((totalChunks - chunkIndices.length + resentCount) / Math.max(totalChunks, 1)) * 100),
        speedBps,
        etaSec: speedBps > 0 ? ((chunkIndices.length - resentCount) * chunkSize) / speedBps : 0,
      });
    }
  }

  sendControlMessage(channel, {
    type: 'transfer-complete',
    transferId,
    fileId,
    totalBytes,
    totalChunks,
    chunkSize,
    sha256,
    verifyMode,
    isLastInBatch: fileIndexInBatch >= totalFilesInBatch - 1,
  });

  return { resentCount, durationSec: Math.max((performance.now() - startedAt) / 1000, 0.01) };
}
