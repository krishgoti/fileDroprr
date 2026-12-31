package com.xenderneo.service;

import com.xenderneo.config.AppProperties;
import com.xenderneo.domain.SharingRoomEntity;
import com.xenderneo.domain.TransferParticipantEntity;
import com.xenderneo.repository.SharingRoomRepository;
import com.xenderneo.repository.TransferParticipantRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Manages 1-to-N multi-device sharing rooms with per-room synchronization,
 * atomic capacity enforcement, overflow-safe metadata checks, and targeted signaling isolation.
 * Zero file bytes are stored on the server.
 */
@Service
public class RoomManagementService {
    public static final int DEFAULT_MAX_RECEIVERS = 5;
    public static final int ABSOLUTE_MAX_RECEIVERS = 10;

    public static final class Participant {
        public final String receiverId;
        public final String socketId;
        public final PresenceService.PeerInfo device;
        public volatile String status;
        public final Instant joinedAt;

        Participant(String receiverId, String socketId, PresenceService.PeerInfo device, Instant joinedAt) {
            this.receiverId = receiverId;
            this.socketId = socketId;
            this.device = device;
            this.status = "PENDING";
            this.joinedAt = joinedAt;
        }

        public Map<String, Object> toPublicMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("receiverId", receiverId);
            m.put("name", device.name());
            m.put("deviceType", device.deviceType());
            m.put("platform", device.platform());
            m.put("status", status);
            m.put("joinedAt", joinedAt.toEpochMilli());
            return m;
        }
    }

    public static final class Room {
        public final String code;
        public final String senderSocketId;
        public final PresenceService.PeerInfo senderDevice;
        public final List<SessionService.FileMeta> files;
        public final long totalSize;
        public volatile int maxReceivers;
        public volatile boolean allowLateJoin;
        public volatile boolean transferStarted;
        public final Instant createdAt;
        public final Instant expiresAt;
        public final ConcurrentHashMap<String, Participant> participants = new ConcurrentHashMap<>();

        Room(String code, String senderSocketId, PresenceService.PeerInfo senderDevice,
             List<SessionService.FileMeta> files, long totalSize, int maxReceivers,
             boolean allowLateJoin, Instant createdAt, Instant expiresAt) {
            this.code = code;
            this.senderSocketId = senderSocketId;
            this.senderDevice = senderDevice;
            this.files = Collections.unmodifiableList(files);
            this.totalSize = totalSize;
            this.maxReceivers = maxReceivers;
            this.allowLateJoin = allowLateJoin;
            this.createdAt = createdAt;
            this.expiresAt = expiresAt;
        }

        public int countActiveParticipants() {
            int n = 0;
            for (Participant p : participants.values()) {
                if ("PENDING".equals(p.status) || "APPROVED".equals(p.status) || "TRANSFERRING".equals(p.status)) n++;
            }
            return n;
        }
    }

    public record RoomResult<T>(boolean ok, T data, String error) {
        public static <T> RoomResult<T> success(T data) { return new RoomResult<>(true, data, null); }
        public static <T> RoomResult<T> failure(String error) { return new RoomResult<>(false, null, error); }
    }

    public record JoinRoomResult(Room room, Participant participant) {}
    public record RoomLeaveEvent(String code, boolean roomClosed, String senderSocketId, List<String> notifyReceiverSockets, String receiverId) {}

    private final Object capacityLock = new Object();
    private final ConcurrentHashMap<String, Room> rooms = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> socketToRoom = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> socketToReceiverId = new ConcurrentHashMap<>();

    private final AppProperties props;
    private final SharingRoomRepository roomRepo;
    private final TransferParticipantRepository participantRepo;

    public RoomManagementService(AppProperties props, SharingRoomRepository roomRepo,
                                 TransferParticipantRepository participantRepo) {
        this.props = props;
        this.roomRepo = roomRepo;
        this.participantRepo = participantRepo;
    }

    @Transactional
    public RoomResult<Room> createRoom(String senderSocketId, PresenceService.PeerInfo sender,
                                       List<Map<String, Object>> rawFiles, Integer requestedMax,
                                       Boolean allowLateJoin) {
        if (rawFiles == null || rawFiles.isEmpty()) return RoomResult.failure("Select at least one file.");
        if (rawFiles.size() > props.maxFilesPerBatch()) {
            return RoomResult.failure("Maximum " + props.maxFilesPerBatch() + " files per batch.");
        }

        List<SessionService.FileMeta> validated = new ArrayList<>();
        Set<String> seenIds = new HashSet<>();
        long totalSize = 0L;
        for (Map<String, Object> raw : rawFiles) {
            if (raw == null) return RoomResult.failure("Missing file metadata.");
            long size = parseSize(raw.get("size"));
            if (size <= 0 || size > props.maxFileSizeBytes()) {
                return RoomResult.failure("Invalid file size.");
            }
            try {
                totalSize = Math.addExact(totalSize, size);
            } catch (ArithmeticException overflow) {
                return RoomResult.failure("Total batch size overflow.");
            }
            if (totalSize > props.maxBatchSizeBytes()) {
                return RoomResult.failure("Batch exceeds maximum allowed aggregate size.");
            }
            String name = Sanitizer.filename(asStr(raw.get("name")));
            String relPath = Sanitizer.relativePath(asStr(raw.get("relativePath")), name);
            String type = Sanitizer.mimeType(asStr(raw.get("type")));
            String sha = Sanitizer.sha256(asStr(raw.get("sha256")));
            String id = Sanitizer.text(asStr(raw.get("id")), 64, UUID.randomUUID().toString());
            if (!seenIds.add(id)) return RoomResult.failure("Duplicate file ID in room: " + id);
            validated.add(new SessionService.FileMeta(id, name, relPath, size, type, sha));
        }

        int maxRx = Math.max(1, Math.min(requestedMax != null ? requestedMax : DEFAULT_MAX_RECEIVERS, ABSOLUTE_MAX_RECEIVERS));
        boolean lateJoin = allowLateJoin == null || allowLateJoin;
        Instant now = Instant.now();
        Instant expiresAt = now.plusSeconds(props.sessionTtlSeconds());
        PresenceService.PeerInfo device = sender != null
                ? sender
                : new PresenceService.PeerInfo(senderSocketId, senderSocketId, "Sender Device", "browser", "Browser", now.toEpochMilli(), false);

        Room room;
        synchronized (capacityLock) {
            closeSenderRoom(senderSocketId);
            if (rooms.size() >= props.maxActiveSessions()) {
                return RoomResult.failure("Server is busy. Try again shortly.");
            }
            String code = Sanitizer.generatePairingCode(rooms.keySet());
            room = new Room(code, senderSocketId, device, validated, totalSize, maxRx, lateJoin, now, expiresAt);
            // Persist before publishing to in-memory maps so DB errors cannot leave ghost rooms
            roomRepo.save(new SharingRoomEntity(room.code, device.deviceId(), maxRx, lateJoin, validated.size(), totalSize, "open", now, expiresAt));
            rooms.put(code, room);
            socketToRoom.put(senderSocketId, code);
        }
        return RoomResult.success(room);
    }

    @Transactional
    public RoomResult<JoinRoomResult> joinRoom(String socketId, PresenceService.PeerInfo joiner, String rawCode) {
        String code = rawCode == null ? "" : rawCode.trim().toUpperCase();
        if (!Sanitizer.CODE_PATTERN.matcher(code).matches()) {
            return RoomResult.failure("Invalid room code format.");
        }
        // Leave any previous room BEFORE acquiring the target room lock to prevent lock-ordering deadlocks
        String prev = socketToRoom.get(socketId);
        if (prev != null && !prev.equals(code)) {
            leaveOrDisconnect(socketId);
        }

        Room room = rooms.get(code);
        if (room == null) return RoomResult.failure("Room not found or expired.");

        Participant p;
        Instant now = Instant.now();
        synchronized (room) {
            if (rooms.get(code) != room) return RoomResult.failure("Room not found or expired.");
            if (Instant.now().isAfter(room.expiresAt)) {
                closeRoom(code, "expired");
                return RoomResult.failure("This room has expired.");
            }
            if (room.senderSocketId.equals(socketId)) {
                return RoomResult.failure("Sender cannot join own room as a receiver.");
            }
            if (room.transferStarted && !room.allowLateJoin) {
                return RoomResult.failure("Late joining is disabled for this room.");
            }
            if (room.participants.size() >= ABSOLUTE_MAX_RECEIVERS * 4) {
                return RoomResult.failure("This room has reached its maximum participant history limit.");
            }
            if (room.countActiveParticipants() >= room.maxReceivers) {
                return RoomResult.failure("This room has reached its maximum of " + room.maxReceivers + " receivers.");
            }

            String receiverId = "rx-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
            PresenceService.PeerInfo device = joiner != null
                    ? joiner
                    : new PresenceService.PeerInfo(socketId, socketId, "Receiver Device", "browser", "Browser", now.toEpochMilli(), false);
            p = new Participant(receiverId, socketId, device, now);

            room.participants.put(receiverId, p);
            socketToRoom.put(socketId, code);
            socketToReceiverId.put(socketId, receiverId);
        }

        participantRepo.save(new TransferParticipantEntity(
                code + ":" + p.receiverId, code, p.receiverId, p.device.deviceId(), p.device.name(),
                p.device.platform(), "PENDING", now, now
        ));
        return RoomResult.success(new JoinRoomResult(room, p));
    }

    @Transactional
    public RoomResult<Participant> approveReceiver(String senderSocketId, String code, String receiverId) {
        Room room = getOwnedRoom(senderSocketId, code);
        if (room == null) return RoomResult.failure("Room not found or unauthorized.");
        Participant p;
        synchronized (room) {
            p = room.participants.get(receiverId);
            if (p == null) return RoomResult.failure("Receiver not found.");
            if (!"PENDING".equals(p.status)) {
                return RoomResult.failure("Receiver is no longer pending approval.");
            }
            p.status = "APPROVED";
            room.transferStarted = true;
        }
        updateParticipantStatusDb(room.code, receiverId, "APPROVED");
        return RoomResult.success(p);
    }

    @Transactional
    public RoomResult<Participant> rejectOrCancelReceiver(String senderSocketId, String code, String receiverId, String status) {
        Room room = getOwnedRoom(senderSocketId, code);
        if (room == null) return RoomResult.failure("Room not found or unauthorized.");
        Participant p;
        synchronized (room) {
            p = room.participants.get(receiverId);
            if (p == null) return RoomResult.failure("Receiver not found.");
            if ("DISCONNECTED".equals(p.status) || "CANCELLED".equals(p.status) || "REJECTED".equals(p.status)) {
                return RoomResult.success(p);
            }
            p.status = status;
            socketToRoom.remove(p.socketId, room.code);
            socketToReceiverId.remove(p.socketId, receiverId);
        }
        updateParticipantStatusDb(room.code, receiverId, status);
        return RoomResult.success(p);
    }

    @Transactional
    public RoomResult<Room> updateOptions(String senderSocketId, String code, Boolean allowLateJoin, Integer maxReceivers) {
        Room room = getOwnedRoom(senderSocketId, code);
        if (room == null) return RoomResult.failure("Room not found or unauthorized.");
        synchronized (room) {
            if (allowLateJoin != null) room.allowLateJoin = allowLateJoin;
            if (maxReceivers != null) {
                room.maxReceivers = Math.max(1, Math.min(maxReceivers, ABSOLUTE_MAX_RECEIVERS));
            }
        }
        roomRepo.findById(room.code).ifPresent(entity -> {
            entity.setAllowLateJoin(room.allowLateJoin);
            entity.setMaxReceivers(room.maxReceivers);
            roomRepo.save(entity);
        });
        return RoomResult.success(room);
    }

    public Room getRoom(String code) {
        return code == null ? null : rooms.get(code.trim().toUpperCase());
    }

    public Room getRoomBySocket(String socketId) {
        String code = socketToRoom.get(socketId);
        return code == null ? null : rooms.get(code);
    }

    public String getReceiverId(String socketId) {
        return socketToReceiverId.get(socketId);
    }

    @Transactional
    public RoomLeaveEvent leaveOrDisconnect(String socketId) {
        String code = socketToRoom.remove(socketId);
        String receiverId = socketToReceiverId.remove(socketId);
        if (code == null) return null;
        Room room = rooms.get(code);
        if (room == null) return null;

        synchronized (room) {
            if (socketId.equals(room.senderSocketId)) {
                List<String> notify = new ArrayList<>();
                for (Participant p : room.participants.values()) {
                    socketToRoom.remove(p.socketId, code);
                    socketToReceiverId.remove(p.socketId, p.receiverId);
                    if (!"REJECTED".equals(p.status) && !"CANCELLED".equals(p.status)) {
                        notify.add(p.socketId);
                    }
                }
                closeRoom(code, "sender-left");
                return new RoomLeaveEvent(code, true, null, notify, null);
            }

            if (receiverId != null) {
                Participant p = room.participants.get(receiverId);
                if (p != null) {
                    p.status = "DISCONNECTED";
                    updateParticipantStatusDb(code, receiverId, "DISCONNECTED");
                    return new RoomLeaveEvent(code, false, room.senderSocketId, List.of(), receiverId);
                }
            }
        }
        return null;
    }

    @Transactional
    public List<Room> expireRooms() {
        Instant now = Instant.now();
        List<Room> expired = new ArrayList<>();
        for (Room r : new ArrayList<>(rooms.values())) {
            if (!now.isBefore(r.expiresAt)) {
                Room closed = closeRoom(r.code, "expired");
                if (closed != null) expired.add(closed);
            }
        }
        for (SharingRoomEntity e : roomRepo.findByClosedAtIsNullAndExpiresAtBefore(now)) {
            if (!rooms.containsKey(e.getCode())) {
                e.setState("closed");
                e.setClosedAt(now);
                roomRepo.save(e);
            }
        }
        return expired;
    }

    public int countActiveRooms() { return rooms.size(); }

    private Room getOwnedRoom(String senderSocketId, String code) {
        Room r = getRoom(code);
        return (r != null && r.senderSocketId.equals(senderSocketId)) ? r : null;
    }

    private void closeSenderRoom(String senderSocketId) {
        String existing = socketToRoom.get(senderSocketId);
        if (existing != null) closeRoom(existing, "replaced");
    }

    private Room closeRoom(String code, String state) {
        Room r = rooms.remove(code);
        if (r != null) {
            synchronized (r) {
                socketToRoom.remove(r.senderSocketId, code);
                for (Participant p : r.participants.values()) {
                    socketToRoom.remove(p.socketId, code);
                    socketToReceiverId.remove(p.socketId, p.receiverId);
                }
            }
        }
        roomRepo.findById(code).ifPresent(entity -> {
            entity.setState(state);
            entity.setClosedAt(Instant.now());
            roomRepo.save(entity);
        });
        return r;
    }

    private void updateParticipantStatusDb(String code, String receiverId, String status) {
        participantRepo.findById(code + ":" + receiverId).ifPresent(e -> {
            e.setStatus(status);
            e.setUpdatedAt(Instant.now());
            participantRepo.save(e);
        });
    }

    private static long parseSize(Object raw) {
        if (raw instanceof Number n) return Double.isFinite(n.doubleValue()) ? n.longValue() : -1;
        if (raw instanceof String s) {
            try { return Long.parseLong(s.trim()); } catch (NumberFormatException ignored) { return -1; }
        }
        return -1;
    }

    private static String asStr(Object raw) { return raw instanceof String s ? s : null; }
}
