package com.xenderneo.ws;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.xenderneo.service.PresenceService;
import com.xenderneo.service.RateLimiterService;
import com.xenderneo.service.RoomManagementService;
import com.xenderneo.service.SessionService;
import com.xenderneo.service.TurboStreamService;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

@Component
public class SignalingWebSocketHandler extends TextWebSocketHandler {
    private static final Set<String> ALLOWED_SIGNAL_TYPES = Set.of("offer", "answer", "candidate");
    private static final int MAX_SDP_LENGTH = 65_536;
    private static final long HTTP_IDLE_TIMEOUT_MS = 45_000;
    private static final int MAX_WS_PER_IP = 30;

    private final ConcurrentHashMap<String, AtomicInteger> wsCountByIp = new ConcurrentHashMap<>();

    private final ObjectMapper mapper;
    private final PresenceService presence;
    private final SessionService sessions;
    private final RoomManagementService rooms;
    private final TurboStreamService turbo;
    private final RateLimiterService rateLimiter;

    public SignalingWebSocketHandler(ObjectMapper mapper, PresenceService presence,
                                     SessionService sessions, RoomManagementService rooms,
                                     TurboStreamService turbo, RateLimiterService rateLimiter) {
        this.mapper = mapper;
        this.presence = presence;
        this.sessions = sessions;
        this.rooms = rooms;
        this.turbo = turbo;
        this.rateLimiter = rateLimiter;
    }

    public boolean tryAcquireIpSlot(String clientIp) {
        if (clientIp == null || clientIp.isBlank() || "unknown".equals(clientIp)) return true;
        AtomicInteger counter = wsCountByIp.computeIfAbsent(clientIp, k -> new AtomicInteger(0));
        while (true) {
            int cur = counter.get();
            if (cur >= MAX_WS_PER_IP) return false;
            if (counter.compareAndSet(cur, cur + 1)) return true;
        }
    }

    public void releaseIpSlot(String clientIp) {
        if (clientIp == null || clientIp.isBlank() || "unknown".equals(clientIp)) return;
        AtomicInteger counter = wsCountByIp.get(clientIp);
        if (counter != null && counter.decrementAndGet() <= 0) {
            wsCountByIp.remove(clientIp, counter);
        }
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        presence.attachSocket(session);
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        Map<String, Object> envelope;
        try {
            envelope = mapper.readValue(message.getPayload(), new TypeReference<>() {});
        } catch (Exception e) {
            sendAck(session.getId(), null, false, null, "Malformed JSON message.");
            return;
        }
        Map<String, Object> ack = routeMessage(session.getId(), envelope, false);
        if (ack != null) {
            presence.deliver(session.getId(), ack);
        }
    }

    /**
     * Unified signaling router used by BOTH WebSocket (/ws/signaling) and HTTP fallback (/api/signal/send).
     * Returns the ack envelope map if the message expects an acknowledgement (or null for fire-and-forget).
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> routeMessage(String sid, Map<String, Object> envelope, boolean isHttp) {
        String type = envelope.get("type") instanceof String s ? s : "";
        String requestId = envelope.get("requestId") instanceof String s ? s : null;
        Map<String, Object> payload = envelope.get("payload") instanceof Map<?, ?> m
                ? (Map<String, Object>) m : Map.of();

        return switch (type) {
            case "ping" -> {
                Map<String, Object> pong = Map.of("type", "pong", "data", Map.of("ts", System.currentTimeMillis()));
                if (!isHttp) presence.deliver(sid, pong);
                yield isHttp ? buildAck(requestId, true, Map.of("ts", System.currentTimeMillis()), null) : null;
            }
            case "register-device" -> handleRegister(sid, requestId, payload);
            case "get-nearby" -> handleGetNearby(sid, requestId);
            case "create-session" -> handleCreateSession(sid, requestId, payload);
            case "invite-peer" -> handleInvitePeer(sid, requestId, payload);
            case "join-session" -> handleJoinSession(sid, requestId, payload);
            case "webrtc-signal" -> {
                handleWebRtcSignal(sid, payload);
                yield null;
            }
            case "leave-session" -> {
                applyLeaveOutcome(sessions.leaveOrDisconnect(sid, "left"));
                yield null;
            }
            case "create-room" -> handleCreateRoom(sid, requestId, payload);
            case "join-room" -> handleJoinRoom(sid, requestId, payload);
            case "approve-room-receiver" -> handleApproveRoomReceiver(sid, requestId, payload);
            case "reject-room-receiver" -> handleRejectOrCancelRoomReceiver(sid, requestId, payload, "REJECTED");
            case "cancel-room-receiver" -> handleRejectOrCancelRoomReceiver(sid, requestId, payload, "CANCELLED");
            case "update-room-options" -> handleUpdateRoomOptions(sid, requestId, payload);
            case "room-signal" -> {
                handleRoomSignal(sid, payload);
                yield null;
            }
            case "leave-room" -> {
                applyRoomLeave(rooms.leaveOrDisconnect(sid));
                yield null;
            }
            default -> buildAck(requestId, false, null, "Unknown event type.");
        };
    }

    private Map<String, Object> handleRegister(String sid, String requestId, Map<String, Object> payload) {
        if (!rateLimiter.allow(sid, "register-device", 20, 30_000)) {
            return buildAck(requestId, false, null, "Rate limit exceeded.");
        }
        presence.registerPeer(sid, str(payload.get("deviceId")), str(payload.get("name")),
                str(payload.get("deviceType")), str(payload.get("platform")));
        if (presence.isLocalDiscoveryEnabled()) {
            broadcastNearbyPeers();
        }
        return buildAck(requestId, true, Map.of("selfId", sid, "devices", presence.getNearbySnapshot(sid)), null);
    }

    private Map<String, Object> handleGetNearby(String sid, String requestId) {
        if (!rateLimiter.allow(sid, "get-nearby", 30, 10_000)) {
            return buildAck(requestId, false, null, "Rate limit exceeded.");
        }
        return buildAck(requestId, true, Map.of("devices", presence.getNearbySnapshot(sid)), null);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> handleCreateSession(String sid, String requestId, Map<String, Object> payload) {
        if (!rateLimiter.allow(sid, "create-session", 25, 30_000)) {
            return buildAck(requestId, false, null, "Rate limit exceeded. Please wait a moment.");
        }
        List<Map<String, Object>> rawFiles = payload.get("files") instanceof List<?> list
                ? (List<Map<String, Object>>) list
                : payload.get("metadata") instanceof Map<?, ?> m
                ? List.of((Map<String, Object>) m) : List.of();
        var result = sessions.createSession(sid, presence.getPeer(sid), rawFiles, str(payload.get("mode")));
        if (!result.ok()) return buildAck(requestId, false, null, result.error());

        SessionService.ActiveSession s = result.data();
        Map<String, Object> data = new HashMap<>();
        data.put("code", s.code);
        data.put("turboToken", s.senderTurboToken);
        data.put("expiresAt", s.expiresAt.toEpochMilli());
        data.put("files", s.files);
        data.put("totalSize", s.totalSize);
        data.put("metadata", s.files.isEmpty() ? null : s.files.get(0));
        return buildAck(requestId, true, data, null);
    }

    private Map<String, Object> handleInvitePeer(String sid, String requestId, Map<String, Object> payload) {
        if (!rateLimiter.allow(sid, "invite-peer", 20, 30_000)) {
            return buildAck(requestId, false, null, "Too many invites. Please wait.");
        }
        String targetPeerId = str(payload.get("targetSocketId"));
        String code = str(payload.get("code"));
        if (targetPeerId == null || sid.equals(targetPeerId)) {
            return buildAck(requestId, false, null, "Cannot invite your own device.");
        }
        if (presence.getPeer(targetPeerId) == null || !presence.isAlive(targetPeerId)) {
            return buildAck(requestId, false, null, "Selected device is no longer online.");
        }
        SessionService.ActiveSession s = sessions.getByCode(code);
        if (s == null || !sid.equals(s.senderSocketId)) {
            return buildAck(requestId, false, null, "Create a transfer session first.");
        }
        sendEvent(targetPeerId, "incoming-invite", Map.of(
                "code", s.code, "fromDevice", s.senderDevice.toPublicPeer(), "mode", s.mode,
                "files", s.files, "totalSize", s.totalSize, "expiresAt", s.expiresAt.toEpochMilli()
        ));
        return buildAck(requestId, true, Map.of("sent", true), null);
    }

    private Map<String, Object> handleJoinSession(String sid, String requestId, Map<String, Object> payload) {
        String ip = presence.getClientIp(sid);
        if (!rateLimiter.allow(sid, "join-session", 30, 30_000)
                || (!"unknown".equals(ip) && !rateLimiter.allow("ip:" + ip, "join-session", 40, 30_000))) {
            return buildAck(requestId, false, null, "Too many join attempts. Please slow down.");
        }
        PresenceService.PeerInfo joiner = presence.getPeer(sid);
        var result = sessions.joinSession(sid, joiner, str(payload.get("code")));
        if (!result.ok()) return buildAck(requestId, false, null, result.error());

        SessionService.ActiveSession s = result.data();
        PresenceService.PeerInfo peerInfo = (joiner != null
                ? joiner
                : new PresenceService.PeerInfo(sid, sid, "Connected Device", "browser", "Browser", System.currentTimeMillis(), false)).toPublicPeer();
        sendEvent(s.senderSocketId, "peer-joined", Map.of("code", s.code, "peerDevice", peerInfo));

        Map<String, Object> data = new HashMap<>();
        data.put("code", s.code);
        data.put("turboToken", s.receiverTurboToken);
        data.put("mode", s.mode);
        data.put("expiresAt", s.expiresAt.toEpochMilli());
        data.put("files", s.files);
        data.put("totalSize", s.totalSize);
        data.put("metadata", s.files.isEmpty() ? null : s.files.get(0));
        data.put("peerDevice", s.senderDevice.toPublicPeer());
        return buildAck(requestId, true, data, null);
    }

    @SuppressWarnings("unchecked")
    private void handleWebRtcSignal(String sid, Map<String, Object> payload) {
        if (!rateLimiter.allow(sid, "webrtc-signal", 240, 10_000)) return;
        SessionService.ActiveSession s = sessions.getBySocket(sid);
        if (s == null) return;
        if (Instant.now().isAfter(s.expiresAt)) {
            notifySessionClosed(sessions.destroySession(s.code, "expired"), "expired");
            return;
        }
        if (!(payload.get("signal") instanceof Map<?, ?> rawSig)) return;
        Map<String, Object> signal = (Map<String, Object>) rawSig;
        String sigType = str(signal.get("type"));
        if (sigType == null || !ALLOWED_SIGNAL_TYPES.contains(sigType)) return;
        if ("offer".equals(sigType) || "answer".equals(sigType)) {
            String sdp = str(signal.get("sdp"));
            if (sdp == null || sdp.isEmpty() || sdp.length() > MAX_SDP_LENGTH) return;
        } else if ("candidate".equals(sigType)) {
            if (!(signal.get("candidate") instanceof Map<?, ?> cand)) return;
            if (!(cand.get("candidate") instanceof String cs) || cs.length() > 4096) return;
        }
        String targetId = sid.equals(s.senderSocketId) ? s.receiverSocketId : s.senderSocketId;
        if (targetId != null && presence.isAlive(targetId)) {
            sendEvent(targetId, "webrtc-signal", Map.of("code", s.code, "signal", signal, "fromRole", sessions.getRole(sid)));
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> handleCreateRoom(String sid, String requestId, Map<String, Object> payload) {
        if (!rateLimiter.allow(sid, "create-room", 15, 30_000)) {
            return buildAck(requestId, false, null, "Rate limit exceeded.");
        }
        List<Map<String, Object>> rawFiles = payload.get("files") instanceof List<?> list
                ? (List<Map<String, Object>>) list : List.of();
        Integer maxRx = payload.get("maxReceivers") instanceof Number n ? n.intValue() : null;
        Boolean allowLate = payload.get("allowLateJoin") instanceof Boolean b ? b : null;
        var res = rooms.createRoom(sid, presence.getPeer(sid), rawFiles, maxRx, allowLate);
        if (!res.ok()) return buildAck(requestId, false, null, res.error());
        RoomManagementService.Room r = res.data();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("code", r.code);
        data.put("expiresAt", r.expiresAt.toEpochMilli());
        data.put("maxReceivers", r.maxReceivers);
        data.put("allowLateJoin", r.allowLateJoin);
        data.put("files", r.files);
        data.put("totalSize", r.totalSize);
        return buildAck(requestId, true, data, null);
    }

    private Map<String, Object> handleJoinRoom(String sid, String requestId, Map<String, Object> payload) {
        String ip = presence.getClientIp(sid);
        if (!rateLimiter.allow(sid, "join-room", 30, 30_000)
                || (!"unknown".equals(ip) && !rateLimiter.allow("ip:" + ip, "join-room", 40, 30_000))) {
            return buildAck(requestId, false, null, "Too many join attempts.");
        }
        var res = rooms.joinRoom(sid, presence.getPeer(sid), str(payload.get("code")));
        if (!res.ok()) return buildAck(requestId, false, null, res.error());
        RoomManagementService.Room r = res.data().room();
        RoomManagementService.Participant p = res.data().participant();
        sendEvent(r.senderSocketId, "room-receiver-pending", Map.of("code", r.code, "receiver", p.toPublicMap()));
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("code", r.code);
        data.put("receiverId", p.receiverId);
        data.put("status", p.status);
        data.put("files", r.files);
        data.put("totalSize", r.totalSize);
        data.put("senderDevice", r.senderDevice.toPublicPeer());
        data.put("expiresAt", r.expiresAt.toEpochMilli());
        return buildAck(requestId, true, data, null);
    }

    private Map<String, Object> handleApproveRoomReceiver(String sid, String requestId, Map<String, Object> payload) {
        if (!rateLimiter.allow(sid, "room-admin", 30, 10_000)) {
            return buildAck(requestId, false, null, "Rate limit exceeded.");
        }
        String code = str(payload.get("code"));
        String receiverId = str(payload.get("receiverId"));
        var res = rooms.approveReceiver(sid, code, receiverId);
        if (!res.ok()) return buildAck(requestId, false, null, res.error());
        RoomManagementService.Participant p = res.data();
        sendEvent(p.socketId, "room-approved", Map.of("code", code.toUpperCase(), "receiverId", p.receiverId));
        return buildAck(requestId, true, Map.of("receiver", p.toPublicMap()), null);
    }

    private Map<String, Object> handleRejectOrCancelRoomReceiver(String sid, String requestId, Map<String, Object> payload, String status) {
        if (!rateLimiter.allow(sid, "room-admin", 30, 10_000)) {
            return buildAck(requestId, false, null, "Rate limit exceeded.");
        }
        String code = str(payload.get("code"));
        String receiverId = str(payload.get("receiverId"));
        var res = rooms.rejectOrCancelReceiver(sid, code, receiverId, status);
        if (!res.ok()) return buildAck(requestId, false, null, res.error());
        RoomManagementService.Participant p = res.data();
        sendEvent(p.socketId, "REJECTED".equals(status) ? "room-rejected" : "room-cancelled",
                Map.of("code", code.toUpperCase(), "receiverId", p.receiverId));
        return buildAck(requestId, true, Map.of("receiverId", p.receiverId, "status", status), null);
    }

    private Map<String, Object> handleUpdateRoomOptions(String sid, String requestId, Map<String, Object> payload) {
        if (!rateLimiter.allow(sid, "room-admin", 30, 10_000)) {
            return buildAck(requestId, false, null, "Rate limit exceeded.");
        }
        String code = str(payload.get("code"));
        Boolean allowLate = payload.get("allowLateJoin") instanceof Boolean b ? b : null;
        Integer maxRx = payload.get("maxReceivers") instanceof Number n ? n.intValue() : null;
        var res = rooms.updateOptions(sid, code, allowLate, maxRx);
        if (!res.ok()) return buildAck(requestId, false, null, res.error());
        RoomManagementService.Room r = res.data();
        return buildAck(requestId, true, Map.of("allowLateJoin", r.allowLateJoin, "maxReceivers", r.maxReceivers), null);
    }

    @SuppressWarnings("unchecked")
    private void handleRoomSignal(String sid, Map<String, Object> payload) {
        if (!rateLimiter.allow(sid, "room-signal", 360, 10_000)) return;
        RoomManagementService.Room room = rooms.getRoomBySocket(sid);
        if (room == null || Instant.now().isAfter(room.expiresAt)) return;
        if (!(payload.get("signal") instanceof Map<?, ?> rawSig)) return;
        Map<String, Object> signal = (Map<String, Object>) rawSig;
        String sigType = str(signal.get("type"));
        if (sigType == null || !ALLOWED_SIGNAL_TYPES.contains(sigType)) return;
        if ("offer".equals(sigType) || "answer".equals(sigType)) {
            String sdp = str(signal.get("sdp"));
            if (sdp == null || sdp.isEmpty() || sdp.length() > MAX_SDP_LENGTH) return;
        } else if ("candidate".equals(sigType)) {
            if (!(signal.get("candidate") instanceof Map<?, ?> cand)) return;
            if (!(cand.get("candidate") instanceof String cs) || cs.length() > 4096) return;
        }

        if (sid.equals(room.senderSocketId)) {
            // Sender -> specific target receiver only (zero crosstalk)
            String targetReceiverId = str(payload.get("targetReceiverId"));
            RoomManagementService.Participant p = targetReceiverId != null ? room.participants.get(targetReceiverId) : null;
            if (p != null && "APPROVED".equals(p.status) && presence.isAlive(p.socketId)) {
                sendEvent(p.socketId, "room-signal", Map.of("code", room.code, "signal", signal, "fromRole", "sender"));
            }
        } else {
            // Receiver -> sender only (tagged with verified server receiverId)
            String rxId = rooms.getReceiverId(sid);
            RoomManagementService.Participant p = rxId != null ? room.participants.get(rxId) : null;
            if (p != null && "APPROVED".equals(p.status) && presence.isAlive(room.senderSocketId)) {
                sendEvent(room.senderSocketId, "room-signal", Map.of("code", room.code, "fromReceiverId", rxId, "signal", signal, "fromRole", "receiver"));
            }
        }
    }

    public void disconnectPeer(String peerId) {
        rateLimiter.clearSubject(peerId);
        boolean hadPeer = presence.removePeer(peerId);
        applyLeaveOutcome(sessions.leaveOrDisconnect(peerId, "disconnected"));
        applyRoomLeave(rooms.leaveOrDisconnect(peerId));
        if (hadPeer && presence.isLocalDiscoveryEnabled()) broadcastNearbyPeers();
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        Object ip = session.getAttributes().get("clientIp");
        if (ip instanceof String s) releaseIpSlot(s);
        disconnectPeer(session.getId());
    }

    @Scheduled(fixedDelay = 15_000)
    public void cleanupExpiredAndStale() {
        for (SessionService.ActiveSession s : sessions.expireSessions()) notifySessionClosed(s, "expired");
        for (RoomManagementService.Room r : rooms.expireRooms()) {
            sendEvent(r.senderSocketId, "room-closed", Map.of("code", r.code, "reason", "expired"));
            for (RoomManagementService.Participant p : r.participants.values()) {
                sendEvent(p.socketId, "room-closed", Map.of("code", r.code, "reason", "expired"));
            }
        }
        for (String staleId : presence.findStaleHttpClients(HTTP_IDLE_TIMEOUT_MS)) disconnectPeer(staleId);
    }

    private void applyRoomLeave(RoomManagementService.RoomLeaveEvent ev) {
        if (ev == null) return;
        if (ev.roomClosed()) {
            for (String rxSocket : ev.notifyReceiverSockets()) {
                sendEvent(rxSocket, "room-closed", Map.of("code", ev.code(), "reason", "sender-left"));
            }
        } else if (ev.senderSocketId() != null && ev.receiverId() != null) {
            sendEvent(ev.senderSocketId(), "room-receiver-left", Map.of("code", ev.code(), "receiverId", ev.receiverId()));
        }
    }

    private void applyLeaveOutcome(SessionService.LeaveOutcome outcome) {
        if (outcome == null) return;
        if (outcome.sessionDestroyed()) {
            turbo.cancelPipesForSession(outcome.code());
        }
        if (outcome.notifySocketId() != null) {
            sendEvent(outcome.notifySocketId(), outcome.sessionDestroyed() ? "session-closed" : "peer-left",
                    Map.of("code", outcome.code(), "reason", outcome.reason()));
        }
    }

    private void notifySessionClosed(SessionService.ActiveSession s, String reason) {
        if (s == null) return;
        turbo.cancelPipesForSession(s.code);
        sendEvent(s.senderSocketId, "session-closed", Map.of("code", s.code, "reason", reason));
        if (s.receiverSocketId != null) sendEvent(s.receiverSocketId, "session-closed", Map.of("code", s.code, "reason", reason));
    }

    private void broadcastNearbyPeers() {
        for (String pid : presence.getAllRegisteredPeerIds()) {
            sendEvent(pid, "nearby-devices", Map.of("devices", presence.getNearbySnapshot(pid)));
        }
    }

    private Map<String, Object> buildAck(String requestId, boolean ok, Object data, String error) {
        Map<String, Object> msg = new HashMap<>();
        msg.put("type", "ack");
        if (requestId != null) msg.put("requestId", requestId);
        msg.put("ok", ok);
        if (data != null) msg.put("data", data);
        if (error != null) msg.put("error", error);
        return msg;
    }

    private void sendAck(String peerId, String requestId, boolean ok, Object data, String error) {
        presence.deliver(peerId, buildAck(requestId, ok, data, error));
    }

    private void sendEvent(String peerId, String eventName, Object data) {
        presence.deliver(peerId, Map.of("type", eventName, "data", data));
    }

    private static String str(Object o) { return o instanceof String s ? s : null; }
}
