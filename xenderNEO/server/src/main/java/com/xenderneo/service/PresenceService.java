package com.xenderneo.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.xenderneo.config.AppProperties;
import com.xenderneo.domain.DeviceEntity;
import com.xenderneo.repository.DeviceRepository;
import org.springframework.stereotype.Service;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Tracks online peers across BOTH raw WebSocket (/ws/signaling) AND authenticated HTTP long-poll (/api/signal/*).
 * Stores ONLY SHA-256 hashes of HTTP signaling credentials, enforces max HTTP client limits,
 * allows only one concurrent long-poll per client, and protects critical signaling events from drop.
 */
@Service
public class PresenceService {
    public record PeerInfo(String id, String deviceId, String name, String deviceType, String platform, long onlineAt, boolean busy) {}
    public record HttpOpenResult(boolean ok, String clientId, String token, String error) {}

    private static final int MAX_HTTP_QUEUE_SIZE = 200;
    private static final Set<String> LOW_PRIORITY_EVENTS = Set.of("nearby-devices", "pong");

    private final Object httpCapLock = new Object();
    private final ConcurrentHashMap<String, WebSocketSession> sockets = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, BlockingQueue<Map<String, Object>>> httpQueues = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> httpTokenHashes = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, AtomicBoolean> httpActivePoll = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> httpLastSeen = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, PeerInfo> peers = new ConcurrentHashMap<>();

    private final DeviceRepository deviceRepository;
    private final ObjectMapper mapper;
    private final AppProperties props;

    public PresenceService(DeviceRepository deviceRepository, ObjectMapper mapper, AppProperties props) {
        this.deviceRepository = deviceRepository;
        this.mapper = mapper;
        this.props = props;
    }

    public void attachSocket(WebSocketSession session) {
        sockets.put(session.getId(), session);
    }

    public HttpOpenResult openHttpClient(String clientId) {
        String rawToken = DeviceAuthService.generateToken();
        String tokenHash = DeviceAuthService.hashToken(rawToken);
        synchronized (httpCapLock) {
            if (httpQueues.size() >= props.maxHttpSignalClients()) {
                return new HttpOpenResult(false, null, null, "Maximum HTTP signaling clients reached.");
            }
            httpQueues.put(clientId, new LinkedBlockingQueue<>(MAX_HTTP_QUEUE_SIZE));
            httpTokenHashes.put(clientId, tokenHash);
            httpActivePoll.put(clientId, new AtomicBoolean(false));
            httpLastSeen.put(clientId, System.currentTimeMillis());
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
                // Evict low-priority presence snapshots before ever dropping critical signaling events
                boolean droppedLow = queue.removeIf(ev -> LOW_PRIORITY_EVENTS.contains(String.valueOf(ev.get("type"))));
                if (!droppedLow) {
                    queue.poll();
                }
                queue.offer(message);
            }
        }
    }

    public List<Map<String, Object>> pollHttpEvents(String clientId, long waitMs) throws InterruptedException {
        BlockingQueue<Map<String, Object>> queue = httpQueues.get(clientId);
        if (queue == null) return List.of();
        httpLastSeen.put(clientId, System.currentTimeMillis());
        List<Map<String, Object>> batch = new ArrayList<>();
        Map<String, Object> first = queue.poll(Math.max(0, Math.min(waitMs, 15_000)), TimeUnit.MILLISECONDS);
        if (first != null) {
            batch.add(first);
            queue.drainTo(batch, 50);
        }
        httpLastSeen.put(clientId, System.currentTimeMillis());
        return batch;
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

        deviceRepository.findById(deviceId).ifPresentOrElse(existing -> {
            existing.setName(name);
            existing.setDeviceType(deviceType);
            existing.setPlatform(platform);
            existing.setLastSeenAt(now);
            deviceRepository.save(existing);
        }, () -> deviceRepository.save(new DeviceEntity(deviceId, name, deviceType, platform, now)));
        return info;
    }

    public PeerInfo getPeer(String peerId) { return peerId == null ? null : peers.get(peerId); }
    public Collection<String> getAllRegisteredPeerIds() { return new ArrayList<>(peers.keySet()); }

    public List<PeerInfo> getNearbySnapshot(String excludePeerId) {
        List<PeerInfo> list = new ArrayList<>();
        for (PeerInfo p : peers.values()) {
            if (excludePeerId != null && excludePeerId.equals(p.id())) continue;
            list.add(p);
        }
        return list;
    }

    public boolean removePeer(String peerId) {
        sockets.remove(peerId);
        httpQueues.remove(peerId);
        httpTokenHashes.remove(peerId);
        httpActivePoll.remove(peerId);
        httpLastSeen.remove(peerId);
        return peers.remove(peerId) != null;
    }

    public int countPeers() { return peers.size(); }
}
