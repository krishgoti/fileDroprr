package com.xenderneo.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.xenderneo.config.AppProperties;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.async.DeferredResult;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Tracks online peers across BOTH raw WebSocket (/ws/signaling) AND authenticated HTTP long-poll (/api/signal/*).
 * - Never writes/overwrites authenticated DeviceEntity rows from unauthenticated signaling frames.
 * - Exposes an opaque public device alias to peers (never leaks raw deviceId).
 * - Disables global cross-internet peer enumeration when allowPrivateLanOrigins is false.
 * - Uses non-blocking DeferredResult waiters for HTTP long-polling (prevents Tomcat thread-pool exhaustion).
 */
@Service
public class PresenceService {
    public record PeerInfo(String id, String deviceId, String name, String deviceType, String platform, long onlineAt, boolean busy) {
        public PeerInfo toPublicPeer() {
            String pubId = DeviceAuthService.hashToken("pub:" + deviceId).substring(0, 16);
            return new PeerInfo(id, "peer-" + pubId, name, deviceType, platform, onlineAt, busy);
        }
    }
    public record HttpOpenResult(boolean ok, String clientId, String token, String error) {}

    private static final int MAX_HTTP_QUEUE_SIZE = 200;
    private static final int MAX_HTTP_CLIENTS_PER_IP = 10;
    private static final Set<String> LOW_PRIORITY_EVENTS = Set.of("nearby-devices", "pong");

    private final Object httpCapLock = new Object();
    private final ConcurrentHashMap<String, WebSocketSession> sockets = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> peerIps = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, BlockingQueue<Map<String, Object>>> httpQueues = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> httpTokenHashes = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, AtomicBoolean> httpActivePoll = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> httpLastSeen = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> httpClientIps = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, DeferredResult<ResponseEntity<Map<String, Object>>>> httpWaiters = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, PeerInfo> peers = new ConcurrentHashMap<>();

    private final ObjectMapper mapper;
    private final AppProperties props;

    public PresenceService(ObjectMapper mapper, AppProperties props) {
        this.mapper = mapper;
        this.props = props;
    }

    public void attachSocket(WebSocketSession session) {
        sockets.put(session.getId(), session);
        Object ip = session.getAttributes().get("clientIp");
        if (ip instanceof String s && !s.isBlank()) {
            peerIps.put(session.getId(), s);
        }
    }

    public String getClientIp(String peerId) {
        if (peerId == null) return "unknown";
        String ip = peerIps.get(peerId);
        if (ip != null && !ip.isBlank()) return ip;
        String httpIp = httpClientIps.get(peerId);
        return (httpIp != null && !httpIp.isBlank()) ? httpIp : "unknown";
    }

    public HttpOpenResult openHttpClient(String clientId) {
        return openHttpClient(clientId, "unknown");
    }

    public HttpOpenResult openHttpClient(String clientId, String clientIp) {
        String safeIp = (clientIp == null || clientIp.isBlank()) ? "unknown" : clientIp;
        String rawToken = DeviceAuthService.generateToken();
        String tokenHash = DeviceAuthService.hashToken(rawToken);
        synchronized (httpCapLock) {
            if (httpQueues.size() >= props.maxHttpSignalClients()) {
                return new HttpOpenResult(false, null, null, "Maximum HTTP signaling clients reached.");
            }
            if (!"unknown".equals(safeIp)) {
                long ipCount = httpClientIps.values().stream().filter(safeIp::equals).count();
                if (ipCount >= MAX_HTTP_CLIENTS_PER_IP) {
                    return new HttpOpenResult(false, null, null, "Too many active signaling sessions from this IP.");
                }
            }
            httpQueues.put(clientId, new LinkedBlockingQueue<>(MAX_HTTP_QUEUE_SIZE));
            httpTokenHashes.put(clientId, tokenHash);
            httpActivePoll.put(clientId, new AtomicBoolean(false));
            httpLastSeen.put(clientId, System.currentTimeMillis());
            httpClientIps.put(clientId, safeIp);
            peerIps.put(clientId, safeIp);
        }
        return new HttpOpenResult(true, clientId, rawToken, null);
    }

    public boolean verifyHttpCredential(String clientId, String presentedToken) {
        if (clientId == null || presentedToken == null || presentedToken.isBlank()) return false;
        String storedHash = httpTokenHashes.get(clientId);
        return storedHash != null && DeviceAuthService.matchesToken(presentedToken, storedHash);
    }

    public boolean tryAcquirePoll(String clientId) {
        AtomicBoolean flag = httpActivePoll.get(clientId);
        return flag != null && flag.compareAndSet(false, true);
    }

    public void releasePoll(String clientId) {
        httpWaiters.remove(clientId);
        AtomicBoolean flag = httpActivePoll.get(clientId);
        if (flag != null) flag.set(false);
    }

    public void touchHttpClient(String clientId) {
        if (httpQueues.containsKey(clientId)) {
            httpLastSeen.put(clientId, System.currentTimeMillis());
        }
    }

    public boolean isHttpClient(String peerId) {
        return peerId != null && httpQueues.containsKey(peerId);
    }

    public boolean isAlive(String peerId) {
        if (peerId == null) return false;
        WebSocketSession ws = sockets.get(peerId);
        if (ws != null && ws.isOpen()) return true;
        return httpQueues.containsKey(peerId);
    }

    public void deliver(String peerId, Map<String, Object> message) {
        if (peerId == null) return;
        WebSocketSession ws = sockets.get(peerId);
        if (ws != null && ws.isOpen()) {
            try {
                String json = mapper.writeValueAsString(message);
                synchronized (ws) {
                    if (ws.isOpen()) ws.sendMessage(new TextMessage(json));
                }
            } catch (IOException | IllegalStateException ignored) {
                // Socket closed concurrently
            }
            return;
        }
        BlockingQueue<Map<String, Object>> queue = httpQueues.get(peerId);
        if (queue != null) {
            if (!queue.offer(message)) {
                boolean droppedLow = queue.removeIf(ev -> LOW_PRIORITY_EVENTS.contains(String.valueOf(ev.get("type"))));
                if (!droppedLow) {
                    queue.poll();
                }
                queue.offer(message);
            }
            flushHttpWaiter(peerId);
        }
    }

    public List<Map<String, Object>> drainHttpEvents(String clientId) {
        BlockingQueue<Map<String, Object>> queue = httpQueues.get(clientId);
        if (queue == null) return List.of();
        httpLastSeen.put(clientId, System.currentTimeMillis());
        List<Map<String, Object>> batch = new ArrayList<>();
        queue.drainTo(batch, 50);
        return batch;
    }

    public void registerHttpWaiter(String clientId, DeferredResult<ResponseEntity<Map<String, Object>>> deferred) {
        httpWaiters.put(clientId, deferred);
        // Handle event race between initial drain and waiter registration
        BlockingQueue<Map<String, Object>> queue = httpQueues.get(clientId);
        if (queue != null && !queue.isEmpty()) {
            flushHttpWaiter(clientId);
        }
    }

    private void flushHttpWaiter(String clientId) {
        DeferredResult<ResponseEntity<Map<String, Object>>> waiter = httpWaiters.remove(clientId);
        if (waiter == null || waiter.isSetOrExpired()) return;
        List<Map<String, Object>> events = drainHttpEvents(clientId);
        if (!events.isEmpty()) {
            waiter.setResult(ResponseEntity.ok(Map.of("ok", true, "events", events)));
        }
    }

    public List<String> findStaleHttpClients(long maxIdleMs) {
        long cutoff = System.currentTimeMillis() - maxIdleMs;
        List<String> stale = new ArrayList<>();
        for (var entry : httpLastSeen.entrySet()) {
            if (entry.getValue() < cutoff) stale.add(entry.getKey());
        }
        return stale;
    }

    public int countHttpClients() {
        return httpQueues.size();
    }

    public PeerInfo registerPeer(String peerId, String rawDeviceId, String rawName, String rawType, String rawPlatform) {
        String deviceId = Sanitizer.text(rawDeviceId, 64, peerId);
        String name = Sanitizer.text(rawName, 40, "fileDroprr Device");
        String deviceType = Sanitizer.deviceType(rawType);
        String platform = Sanitizer.text(rawPlatform, 40, "Browser");
        Instant now = Instant.now();

        PeerInfo info = new PeerInfo(peerId, deviceId, name, deviceType, platform, now.toEpochMilli(), false);
        peers.put(peerId, info);
        return info;
    }

    public PeerInfo getPeer(String peerId) { return peerId == null ? null : peers.get(peerId); }
    public Collection<String> getAllRegisteredPeerIds() { return new ArrayList<>(peers.keySet()); }

    public boolean isLocalDiscoveryEnabled() {
        return props.allowPrivateLanOrigins();
    }

    public List<PeerInfo> getNearbySnapshot(String excludePeerId) {
        // Never enumerate all connected internet users globally in production
        if (!props.allowPrivateLanOrigins()) {
            return List.of();
        }
        List<PeerInfo> list = new ArrayList<>();
        for (PeerInfo p : peers.values()) {
            if (excludePeerId != null && excludePeerId.equals(p.id())) continue;
            list.add(p.toPublicPeer());
        }
        return list;
    }

    public boolean removePeer(String peerId) {
        sockets.remove(peerId);
        peerIps.remove(peerId);
        DeferredResult<ResponseEntity<Map<String, Object>>> waiter = httpWaiters.remove(peerId);
        if (waiter != null && !waiter.isSetOrExpired()) {
            waiter.setResult(ResponseEntity.status(404).body(Map.of("ok", false, "events", List.of())));
        }
        httpQueues.remove(peerId);
        httpTokenHashes.remove(peerId);
        httpActivePoll.remove(peerId);
        httpLastSeen.remove(peerId);
        httpClientIps.remove(peerId);
        return peers.remove(peerId) != null;
    }

    public int countPeers() { return peers.size(); }
}
