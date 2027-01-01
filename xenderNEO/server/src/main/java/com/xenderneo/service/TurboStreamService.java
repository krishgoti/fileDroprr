package com.xenderneo.service;

import com.xenderneo.config.AppProperties;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Zero-disk, RAM-piped LAN transfer bridge (optional fallback to WebRTC DataChannels).
 * Enforces explicit stream lifecycle, single-upload/single-download exclusivity,
 * exact expected byte count verification, reliable EOF delivery, active-stream-safe
 * reaping, and bounded concurrent stream capacity.
 * NOTE: This RAM pipe does NOT support durable/resumable HTTP transfers.
 */
@Service
public class TurboStreamService {
    public enum StreamState { CREATED, UPLOADING, STREAMING, COMPLETED, FAILED, EXPIRED, CANCELLED }

    public static final class StreamConflictException extends RuntimeException {
        public StreamConflictException(String message) { super(message); }
    }

    public static final class StreamCapacityException extends RuntimeException {
        public StreamCapacityException(String message) { super(message); }
    }

    public static final class ByteCountMismatchException extends IOException {
        public ByteCountMismatchException(String message) { super(message); }
    }

    // 64 x 256 KB = 16 MB max bounded in-flight buffer per active stream
    private static final int CHUNK_SIZE = 256 * 1024;
    private static final int QUEUE_CAPACITY = 64;
    private static final long WAIT_TIMEOUT_SECONDS = 120;
    private static final long RECEIVER_ATTACH_TIMEOUT_SECONDS = 60;
    private static final long STALE_IDLE_MS = 3 * 60 * 1000L;

    public static final class StreamPipe {
        final String key;
        final String fileName;
        final String contentType;
        final long expectedSize;
        final long createdAt = System.currentTimeMillis();
        volatile long lastActivityAt = createdAt;
        final BlockingQueue<byte[]> queue = new ArrayBlockingQueue<>(QUEUE_CAPACITY);
        final CompletableFuture<Boolean> receiverAttached = new CompletableFuture<>();
        public final AtomicBoolean uploadClaimed = new AtomicBoolean(false);
        public final AtomicBoolean downloadClaimed = new AtomicBoolean(false);
        volatile StreamState state = StreamState.CREATED;
        volatile boolean eofReached = false;
        volatile String failureReason = null;
        volatile long uploadedBytes = 0;
        volatile long downloadedBytes = 0;

        StreamPipe(String key, String fileName, String contentType, long expectedSize) {
            this.key = key;
            this.fileName = fileName;
            this.contentType = contentType;
            this.expectedSize = expectedSize;
        }

        void touch() {
            this.lastActivityAt = System.currentTimeMillis();
        }

        boolean isActive() {
            return state == StreamState.CREATED || state == StreamState.UPLOADING || state == StreamState.STREAMING;
        }

        public boolean isDownloadClaimed() {
            return downloadClaimed.get();
        }

        public void fail(StreamState newState, String reason) {
            if (state != StreamState.COMPLETED) {
                this.state = newState;
                this.failureReason = reason;
            }
            this.receiverAttached.complete(false);
            touch();
        }
    }

    private record DownloadTicket(String sessionCode, String fileId, long expiresAtMs) {}
    public record StreamOutcome(String state, long downloadedBytes, long expectedSize, String reason, long recordedAtMs) {}

    private static final long OUTCOME_TTL_MS = 2 * 60 * 1000L;

    private final Object pipeLock = new Object();
    private final ConcurrentHashMap<String, StreamPipe> pipes = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, DownloadTicket> downloadTickets = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, StreamOutcome> recentOutcomes = new ConcurrentHashMap<>();
    private final AppProperties props;

    public TurboStreamService(AppProperties props) {
        this.props = props;
    }

    /**
     * Issues a single-use, 60-second download ticket bound to (sessionCode, fileId)
     * so reusable receiver Turbo tokens are never placed in URL query strings.
     */
    public String issueDownloadTicket(String sessionCode, String fileId) {
        String ticket = DeviceAuthService.generateToken();
        downloadTickets.put(ticket, new DownloadTicket(
                sessionCode.trim().toUpperCase(),
                Sanitizer.text(fileId, 64, "default"),
                System.currentTimeMillis() + 60_000L
        ));
        return ticket;
    }

    public boolean consumeDownloadTicket(String ticket, String sessionCode, String fileId) {
        if (ticket == null || ticket.isBlank()) return false;
        DownloadTicket found = downloadTickets.remove(ticket.trim());
        if (found == null) return false;
        if (System.currentTimeMillis() > found.expiresAtMs()) return false;
        return found.sessionCode().equals(sessionCode.trim().toUpperCase())
                && found.fileId().equals(Sanitizer.text(fileId, 64, "default"));
    }

    public boolean claimDownload(StreamPipe pipe) {
        return pipe != null && pipe.downloadClaimed.compareAndSet(false, true);
    }

    public StreamOutcome getOutcome(String code, String fileId) {
        String k = key(code, fileId);
        StreamPipe active = pipes.get(k);
        if (active != null) {
            return new StreamOutcome(active.state.name(), active.downloadedBytes, active.expectedSize, active.failureReason, System.currentTimeMillis());
        }
        StreamOutcome stored = recentOutcomes.get(k);
        if (stored != null && (System.currentTimeMillis() - stored.recordedAtMs()) <= OUTCOME_TTL_MS) {
            return stored;
        }
        return null;
    }

    private void recordOutcome(StreamPipe pipe) {
        recentOutcomes.put(pipe.key, new StreamOutcome(
                pipe.state.name(), pipe.downloadedBytes, pipe.expectedSize, pipe.failureReason, System.currentTimeMillis()
        ));
    }

    public void cancelPipesForSession(String sessionCode) {
        if (sessionCode == null || sessionCode.isBlank()) return;
        String prefix = sessionCode.trim().toUpperCase() + "::";
        pipes.entrySet().removeIf(entry -> {
            if (entry.getKey().startsWith(prefix)) {
                entry.getValue().fail(StreamState.CANCELLED, "Session closed.");
                recordOutcome(entry.getValue());
                return true;
            }
            return false;
        });
        downloadTickets.values().removeIf(t -> t.sessionCode().equals(sessionCode.trim().toUpperCase()));
    }

    public String key(String code, String fileId) {
        return code.trim().toUpperCase() + "::" + Sanitizer.text(fileId, 64, "default");
    }

    public StreamPipe getOrCreate(String code, String fileId, String fileName, String contentType, long expectedSize) {
        String k = key(code, fileId);
        synchronized (pipeLock) {
            StreamPipe existing = pipes.get(k);
            if (existing != null && existing.isActive()) {
                return existing;
            }
            if (pipes.size() >= props.maxConcurrentTurboStreams()) {
                throw new StreamCapacityException("Too many active Turbo streams. Try again shortly.");
            }
            StreamPipe fresh = new StreamPipe(k, Sanitizer.filename(fileName), Sanitizer.mimeType(contentType), expectedSize);
            pipes.put(k, fresh);
            return fresh;
        }
    }

    public long pumpUpload(StreamPipe pipe, InputStream in, SessionService.ActiveSession session) throws IOException, InterruptedException {
        if (!pipe.uploadClaimed.compareAndSet(false, true)) {
            throw new StreamConflictException("An upload is already in progress for this file.");
        }
        pipe.state = StreamState.UPLOADING;
        pipe.touch();

        try {
            Boolean attached = pipe.receiverAttached.get(RECEIVER_ATTACH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (!Boolean.TRUE.equals(attached)) {
                throw new IOException("Receiver cancelled or failed to connect.");
            }
        } catch (TimeoutException | ExecutionException e) {
            pipe.fail(StreamState.EXPIRED, "Receiver did not start downloading in time.");
            pipes.remove(pipe.key, pipe);
            throw new IOException("Receiver did not start downloading in time.");
        }

        pipe.state = StreamState.STREAMING;
        long total = 0;
        byte[] readBuf = new byte[CHUNK_SIZE];
        try {
            int n;
            while ((n = in.read(readBuf)) != -1) {
                if (pipe.state == StreamState.FAILED || pipe.state == StreamState.CANCELLED || pipe.state == StreamState.EXPIRED) {
                    throw new IOException("Receiver disconnected.");
                }
                if (n == 0) continue;
                if (total + n > pipe.expectedSize) {
                    pipe.fail(StreamState.FAILED, "Upload exceeded declared file size.");
                    throw new ByteCountMismatchException("Upload exceeded declared file size of " + pipe.expectedSize + " bytes.");
                }
                byte[] chunk = new byte[n];
                System.arraycopy(readBuf, 0, chunk, 0, n);
                if (!pipe.queue.offer(chunk, WAIT_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                    pipe.fail(StreamState.FAILED, "Transfer stalled waiting for receiver.");
                    throw new IOException("Transfer stalled waiting for receiver.");
                }
                total += n;
                pipe.uploadedBytes = total;
                pipe.touch();
                if (session != null) session.touchTransferActivity();
            }

            if (total != pipe.expectedSize) {
                pipe.fail(StreamState.FAILED, "Upload ended before declared file size.");
                throw new ByteCountMismatchException("Upload ended early: received " + total + " of " + pipe.expectedSize + " bytes.");
            }
            pipe.eofReached = true;
            pipe.touch();
            return total;
        } catch (IOException | InterruptedException e) {
            pipe.fail(StreamState.FAILED, e.getMessage());
            pipes.remove(pipe.key, pipe);
            throw e;
        }
    }

    public long pumpDownload(StreamPipe pipe, OutputStream out, SessionService.ActiveSession session) throws IOException, InterruptedException {
        if (!pipe.downloadClaimed.compareAndSet(false, true)) {
            throw new StreamConflictException("A download is already in progress for this file.");
        }
        return pumpDownloadInternal(pipe, out, session);
    }

    public long pumpClaimedDownload(StreamPipe pipe, OutputStream out, SessionService.ActiveSession session) throws IOException, InterruptedException {
        return pumpDownloadInternal(pipe, out, session);
    }

    private long pumpDownloadInternal(StreamPipe pipe, OutputStream out, SessionService.ActiveSession session) throws IOException, InterruptedException {
        pipe.touch();
        pipe.receiverAttached.complete(true);

        long total = 0;
        long idleStart = System.currentTimeMillis();
        try {
            while (true) {
                byte[] chunk = pipe.queue.poll(250, TimeUnit.MILLISECONDS);
                if (chunk == null) {
                    if (pipe.eofReached && pipe.queue.isEmpty()) {
                        break;
                    }
                    if (pipe.state == StreamState.FAILED || pipe.state == StreamState.CANCELLED || pipe.state == StreamState.EXPIRED) {
                        throw new IOException(pipe.failureReason != null ? pipe.failureReason : "Sender disconnected.");
                    }
                    if ((System.currentTimeMillis() - idleStart) > WAIT_TIMEOUT_SECONDS * 1000L) {
                        pipe.fail(StreamState.EXPIRED, "Transfer timed out waiting for sender.");
                        throw new IOException("Transfer timed out waiting for sender.");
                    }
                    continue;
                }
                idleStart = System.currentTimeMillis();
                out.write(chunk);
                total += chunk.length;
                pipe.downloadedBytes = total;
                pipe.touch();
                if (session != null) session.touchTransferActivity();
                if (total % (1024 * 1024) < CHUNK_SIZE) {
                    out.flush();
                }
            }

            if (total != pipe.expectedSize) {
                pipe.fail(StreamState.FAILED, "Downloaded byte count mismatch.");
                throw new ByteCountMismatchException("Download mismatch: received " + total + " of " + pipe.expectedSize + " bytes.");
            }
            out.flush();
            pipe.state = StreamState.COMPLETED;
            pipe.touch();
            return total;
        } catch (IOException | InterruptedException e) {
            pipe.fail(StreamState.FAILED, e.getMessage());
            throw e;
        } finally {
            recordOutcome(pipe);
            pipes.remove(pipe.key, pipe);
        }
    }

    public int countActivePipes() {
        return pipes.size();
    }

    @Scheduled(fixedDelay = 30_000)
    public void cleanupStalePipes() {
        long now = System.currentTimeMillis();
        pipes.entrySet().removeIf(entry -> {
            StreamPipe p = entry.getValue();
            boolean idleTooLong = (now - p.lastActivityAt) > STALE_IDLE_MS;
            if (!p.isActive() && idleTooLong) {
                return true;
            }
            if (p.isActive() && idleTooLong && !p.receiverAttached.isDone()) {
                p.fail(StreamState.EXPIRED, "Stream expired waiting for peer.");
                return true;
            }
            return false;
        });
        downloadTickets.values().removeIf(t -> now > t.expiresAtMs());
        recentOutcomes.values().removeIf(o -> (now - o.recordedAtMs()) > OUTCOME_TTL_MS);
    }
}
