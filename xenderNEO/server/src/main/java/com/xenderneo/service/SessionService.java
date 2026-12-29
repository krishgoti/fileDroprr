package com.xenderneo.service;

import com.xenderneo.config.AppProperties;
import com.xenderneo.domain.PairingSessionEntity;
import com.xenderneo.domain.SessionFileEntity;
import com.xenderneo.repository.PairingSessionRepository;
import com.xenderneo.repository.SessionFileRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class SessionService {
    public record FileMeta(String id, String name, String relativePath, long size, String type, String sha256) {}

    public static final class ActiveSession {
        public final String code;
        public final String senderTurboToken;
        public final String receiverTurboToken;
        public final String senderSocketId;
        public volatile String receiverSocketId;
        public final String mode;
        public final List<FileMeta> files;
        public final Map<String, FileMeta> filesById;
        public final long totalSize;
        public final PresenceService.PeerInfo senderDevice;
        public final Instant createdAt;
        public final Instant expiresAt;
        public volatile String state;
        public volatile long lastActiveTransferAt;

        ActiveSession(String code, String senderTurboToken, String receiverTurboToken,
                      String senderSocketId, String mode, List<FileMeta> files,
                      long totalSize, PresenceService.PeerInfo senderDevice,
                      Instant createdAt, Instant expiresAt) {
            this.code = code;
            this.senderTurboToken = senderTurboToken;
            this.receiverTurboToken = receiverTurboToken;
            this.senderSocketId = senderSocketId;
            this.mode = mode;
            this.files = Collections.unmodifiableList(files);
            Map<String, FileMeta> byId = new HashMap<>();
            for (FileMeta f : files) byId.put(f.id(), f);
            this.filesById = Collections.unmodifiableMap(byId);
            this.totalSize = totalSize;
            this.senderDevice = senderDevice;
            this.createdAt = createdAt;
            this.expiresAt = expiresAt;
            this.state = "waiting";
            this.lastActiveTransferAt = 0L;
        }

        public FileMeta findFile(String fileId) {
            return fileId == null ? null : filesById.get(fileId);
        }

        public boolean isValidSenderToken(String candidate) {
            return constantTimeEquals(senderTurboToken, candidate);
        }

        public boolean isValidReceiverToken(String candidate) {
            return constantTimeEquals(receiverTurboToken, candidate);
        }

        public boolean isExpired() {
            return !Instant.now().isBefore(expiresAt);
        }

        public void touchTransferActivity() {
            this.lastActiveTransferAt = System.currentTimeMillis();
        }
    }

    public record SessionResult<T>(boolean ok, T data, String error) {
        public static <T> SessionResult<T> success(T data) { return new SessionResult<>(true, data, null); }
        public static <T> SessionResult<T> failure(String error) { return new SessionResult<>(false, null, error); }
    }

    public record LeaveOutcome(String code, boolean sessionDestroyed, String notifySocketId, String reason) {}

    private static final SecureRandom TOKEN_RANDOM = new SecureRandom();
    private static final long ACTIVE_TRANSFER_GRACE_MS = 2 * 60 * 1000L;

    private final Object capacityLock = new Object();
    private final ConcurrentHashMap<String, ActiveSession> activeSessions = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> socketToCode = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> socketToRole = new ConcurrentHashMap<>();

    private final AppProperties props;
    private final PairingSessionRepository sessionRepo;
    private final SessionFileRepository fileRepo;

    public SessionService(AppProperties props, PairingSessionRepository sessionRepo, SessionFileRepository fileRepo) {
        this.props = props;
        this.sessionRepo = sessionRepo;
        this.fileRepo = fileRepo;
    }

    @Transactional
    public SessionResult<ActiveSession> createSession(String socketId, PresenceService.PeerInfo peer,
                                                      List<Map<String, Object>> rawFiles, String mode) {
        if (rawFiles == null || rawFiles.isEmpty()) return SessionResult.failure("Select at least one file.");
        if (rawFiles.size() > props.maxFilesPerBatch()) {
            return SessionResult.failure("Maximum " + props.maxFilesPerBatch() + " files per batch.");
        }

        List<FileMeta> validated = new ArrayList<>();
        Set<String> seenIds = new HashSet<>();
        long totalSize = 0L;
        for (Map<String, Object> raw : rawFiles) {
            if (raw == null) return SessionResult.failure("Missing file metadata.");
            long size = parseSize(raw.get("size"));
            if (size <= 0 || size > props.maxFileSizeBytes()) {
                long limitGb = Math.max(1, Math.round(props.maxFileSizeBytes() / (1024.0 * 1024.0 * 1024.0)));
                return SessionResult.failure("Invalid file size. Limit is " + limitGb + " GB per file.");
            }
            try {
                totalSize = Math.addExact(totalSize, size);
            } catch (ArithmeticException overflow) {
                return SessionResult.failure("Total batch size overflow.");
            }
            if (totalSize > props.maxBatchSizeBytes()) {
                return SessionResult.failure("Batch exceeds maximum allowed aggregate size.");
            }
            String name = Sanitizer.filename(asString(raw.get("name")));
            String relPath = Sanitizer.relativePath(asString(raw.get("relativePath")), name);
            String type = Sanitizer.mimeType(asString(raw.get("type")));
            String sha = Sanitizer.sha256(asString(raw.get("sha256")));
            String id = Sanitizer.text(asString(raw.get("id")), 64, UUID.randomUUID().toString());
            if (!seenIds.add(id)) {
                return SessionResult.failure("Duplicate file ID in session: " + id);
            }
            validated.add(new FileMeta(id, name, relPath, size, type, sha));
        }

        Instant now = Instant.now();
        Instant expiresAt = now.plusSeconds(props.sessionTtlSeconds());
        String safeMode = "receive".equalsIgnoreCase(mode) ? "receive" : "send";
        PresenceService.PeerInfo device = peer != null
                ? peer
                : new PresenceService.PeerInfo(socketId, socketId, "Remote Device", "browser", "Browser", now.toEpochMilli(), false);

        ActiveSession session;
        synchronized (capacityLock) {
            closeExistingForSocket(socketId, "replaced");
            if (activeSessions.size() >= props.maxActiveSessions()) {
                return SessionResult.failure("Server is busy. Try again shortly.");
            }
            String code = Sanitizer.generatePairingCode(activeSessions.keySet());
            session = new ActiveSession(
                    code, generateToken(), generateToken(),
                    socketId, safeMode, validated, totalSize, device, now, expiresAt
            );
            activeSessions.put(code, session);
            socketToCode.put(socketId, code);
            socketToRole.put(socketId, "sender");
        }

        sessionRepo.save(new PairingSessionEntity(session.code, device.deviceId(), safeMode, "waiting", validated.size(), totalSize, now, expiresAt));
        for (FileMeta f : validated) {
            fileRepo.save(new SessionFileEntity(f.id(), session.code, f.name(), f.relativePath(), f.size(), f.type(), f.sha256()));
        }
        return SessionResult.success(session);
    }

    @Transactional
    public SessionResult<ActiveSession> createReceiveSession(String socketId, PresenceService.PeerInfo peer, String fallbackName) {
        Instant now = Instant.now();
        Instant expiresAt = now.plusSeconds(props.sessionTtlSeconds());
        PresenceService.PeerInfo device = peer != null
                ? peer
                : new PresenceService.PeerInfo(socketId, socketId, Sanitizer.text(fallbackName, 40, "Receiver PC"), "desktop", "Browser", now.toEpochMilli(), false);

        ActiveSession session;
        synchronized (capacityLock) {
            closeExistingForSocket(socketId, "replaced");
            if (activeSessions.size() >= props.maxActiveSessions()) {
                return SessionResult.failure("Server is busy. Try again shortly.");
            }
            String code = Sanitizer.generatePairingCode(activeSessions.keySet());
            session = new ActiveSession(
                    code, generateToken(), generateToken(),
                    socketId, "receive-host", List.of(), 0L, device, now, expiresAt
            );
            activeSessions.put(code, session);
            socketToCode.put(socketId, code);
            socketToRole.put(socketId, "receiver-host");
        }
        sessionRepo.save(new PairingSessionEntity(session.code, device.deviceId(), "receive-host", "waiting", 0, 0L, now, expiresAt));
        return SessionResult.success(session);
    }

    @Transactional
    public SessionResult<ActiveSession> joinSession(String socketId, PresenceService.PeerInfo joiner, String rawCode) {
        String code = rawCode == null ? "" : rawCode.trim().toUpperCase();
        if (!Sanitizer.CODE_PATTERN.matcher(code).matches()) {
            return SessionResult.failure("Invalid pairing code format. Use 6 letters/numbers.");
        }
        ActiveSession session = activeSessions.get(code);
        if (session == null) return SessionResult.failure("Session not found or expired.");

        synchronized (session) {
            if (activeSessions.get(code) != session) {
                return SessionResult.failure("Session not found or expired.");
            }
            if (session.isExpired()) {
                destroySession(code, "expired");
                return SessionResult.failure("This pairing code has expired.");
            }
            if (session.senderSocketId.equals(socketId)) {
                return SessionResult.failure("Sender and receiver must be separate tabs or devices.");
            }
            if (session.receiverSocketId != null && !session.receiverSocketId.equals(socketId)) {
                return SessionResult.failure("This session is already paired with another device.");
            }

            String previousCode = socketToCode.get(socketId);
            if (previousCode != null && !previousCode.equals(code)) closeExistingForSocket(socketId, "left");

            session.receiverSocketId = socketId;
            session.state = "paired";
            socketToCode.put(socketId, code);
            socketToRole.put(socketId, "receiver");
        }

        sessionRepo.findById(code).ifPresent(entity -> {
            entity.setReceiverDeviceId(joiner != null ? joiner.deviceId() : socketId);
            entity.setState("paired");
            sessionRepo.save(entity);
        });
        return SessionResult.success(session);
    }

    public ActiveSession getByCode(String code) {
        return code == null ? null : activeSessions.get(code.trim().toUpperCase());
    }

    public ActiveSession getBySocket(String socketId) {
        String code = socketToCode.get(socketId);
        return code == null ? null : activeSessions.get(code);
    }

    public String getRole(String socketId) { return socketToRole.getOrDefault(socketId, "unknown"); }

    @Transactional
    public LeaveOutcome leaveOrDisconnect(String socketId, String reason) {
        String code = socketToCode.remove(socketId);
        socketToRole.remove(socketId);
        if (code == null) return null;
        ActiveSession session = activeSessions.get(code);
        if (session == null) return null;

        synchronized (session) {
            if (socketId.equals(session.senderSocketId)) {
                destroySession(code, reason);
                return new LeaveOutcome(code, true, session.receiverSocketId, reason);
            }
            if (socketId.equals(session.receiverSocketId)) {
                session.receiverSocketId = null;
                session.state = "waiting";
                sessionRepo.findById(code).ifPresent(entity -> {
                    entity.setReceiverDeviceId(null);
                    entity.setState("waiting");
                    sessionRepo.save(entity);
                });
                return new LeaveOutcome(code, false, session.senderSocketId, reason);
            }
        }
        return null;
    }

    @Transactional
    public ActiveSession destroySession(String code, String reason) {
        ActiveSession session = activeSessions.remove(code);
        if (session != null) {
            synchronized (session) {
                socketToCode.remove(session.senderSocketId, code);
                socketToRole.remove(session.senderSocketId);
                if (session.receiverSocketId != null) {
                    socketToCode.remove(session.receiverSocketId, code);
                    socketToRole.remove(session.receiverSocketId);
                }
                session.state = "closed";
            }
        }
        sessionRepo.findById(code).ifPresent(entity -> {
            entity.setState("closed");
            entity.setClosedAt(Instant.now());
            entity.setClosedReason(reason);
            sessionRepo.save(entity);
        });
        return session;
    }

    @Transactional
    public List<ActiveSession> expireSessions() {
        Instant now = Instant.now();
        long nowMs = now.toEpochMilli();
        List<ActiveSession> expired = new ArrayList<>();
        for (ActiveSession s : new ArrayList<>(activeSessions.values())) {
            // Do not reap a session mid-transfer while bytes are actively moving
            boolean activelyTransferring = s.lastActiveTransferAt > 0
                    && (nowMs - s.lastActiveTransferAt) < ACTIVE_TRANSFER_GRACE_MS;
            if (!now.isBefore(s.expiresAt) && !activelyTransferring) {
                ActiveSession removed = destroySession(s.code, "expired");
                if (removed != null) expired.add(removed);
            }
        }
        List<PairingSessionEntity> staleDb = sessionRepo.findByClosedAtIsNullAndExpiresAtBefore(now);
        for (PairingSessionEntity entity : staleDb) {
            if (!activeSessions.containsKey(entity.getCode())) {
                entity.setState("closed");
                entity.setClosedAt(now);
                entity.setClosedReason("expired");
                sessionRepo.save(entity);
            }
        }
        return expired;
    }

    public int countActive() { return activeSessions.size(); }

    private void closeExistingForSocket(String socketId, String reason) {
        String existing = socketToCode.get(socketId);
        if (existing != null) destroySession(existing, reason);
    }

    private static String generateToken() {
        byte[] bytes = new byte[24];
        TOKEN_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static boolean constantTimeEquals(String expected, String candidate) {
        if (expected == null || candidate == null || candidate.isBlank()) return false;
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                candidate.trim().getBytes(StandardCharsets.UTF_8)
        );
    }

    private static long parseSize(Object raw) {
        if (raw instanceof Number n) return Double.isFinite(n.doubleValue()) ? n.longValue() : -1;
        if (raw instanceof String s) {
            try { return Long.parseLong(s.trim()); } catch (NumberFormatException ignored) { return -1; }
        }
        return -1;
    }

    private static String asString(Object raw) { return raw instanceof String s ? s : null; }
}
