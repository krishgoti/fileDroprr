package com.xenderneo.controller;

import com.xenderneo.config.AppProperties;
import com.xenderneo.config.ClientIpResolver;
import com.xenderneo.service.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.env.Environment;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

@RestController
@RequestMapping("/api")
public class ApiController {
    private final AppProperties props;
    private final PresenceService presence;
    private final SessionService sessions;
    private final RoomManagementService rooms;
    private final TurboStreamService turbo;
    private final MetadataService metadata;
    private final DeviceAuthService deviceAuth;
    private final IceConfigService iceConfig;
    private final RateLimiterService rateLimiter;
    private final ClientIpResolver ipResolver;
    private final Environment env;

    public ApiController(AppProperties props, PresenceService presence,
                         SessionService sessions, RoomManagementService rooms,
                         TurboStreamService turbo, MetadataService metadata,
                         DeviceAuthService deviceAuth, IceConfigService iceConfig,
                         RateLimiterService rateLimiter, ClientIpResolver ipResolver,
                         Environment env) {
        this.props = props;
        this.presence = presence;
        this.sessions = sessions;
        this.rooms = rooms;
        this.turbo = turbo;
        this.metadata = metadata;
        this.deviceAuth = deviceAuth;
        this.iceConfig = iceConfig;
        this.rateLimiter = rateLimiter;
        this.ipResolver = ipResolver;
        this.env = env;
    }

    @GetMapping("/health")
    public Map<String, Object> health(@RequestHeader(value = "X-Admin-Key", required = false) String adminKey) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", "ok");
        body.put("service", "xender-neo-signaling-java");
        body.put("version", "2.0.0");
        body.put("storesFileContents", false);

        // Detailed operational metrics require valid X-Admin-Key
        if (isValidAdminKey(adminKey)) {
            boolean isPostgres = Arrays.asList(env.getActiveProfiles()).contains("postgres");
            body.put("activeSessions", sessions.countActive());
            body.put("activeRooms", rooms.countActiveRooms());
            body.put("activeTurboStreams", turbo.countActivePipes());
            body.put("connectedPeers", presence.countPeers());
            body.put("httpSignalClients", presence.countHttpClients());
            body.put("maxFileSizeBytes", props.maxFileSizeBytes());
            body.put("maxBatchSizeBytes", props.maxBatchSizeBytes());
            body.put("maxFilesPerBatch", props.maxFilesPerBatch());
            body.put("sessionTtlSeconds", props.sessionTtlSeconds());
            body.put("database", isPostgres ? "postgresql-metadata-only" : "h2-postgresql-mode-local");
            body.put("discoveryMode", props.allowPrivateLanOrigins() ? "local-websocket-presence" : "code-pairing-only");
        }
        return body;
    }

    /**
     * Issues (or verifies) a server-derived 256-bit bearer token for a device identity.
     * Raw tokens are never stored in DB (SHA-256 hash only).
     */
    @PostMapping("/devices/auth")
    public ResponseEntity<Map<String, Object>> authDevice(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        String ip = ipResolver.resolve(request);
        if (!rateLimiter.allow("ip:" + ip, "device-auth", 30, 60_000)) {
            return ResponseEntity.status(429).body(Map.of("ok", false, "error", "Too many authentication requests."));
        }
        String presented = DeviceAuthService.extractToken(request);
        var res = deviceAuth.issueOrVerify(asStr(body.get("deviceId")), asStr(body.get("name")),
                asStr(body.get("deviceType")), asStr(body.get("platform")), presented);
        if (!res.ok()) {
            return ResponseEntity.status(res.statusCode()).body(Map.of("ok", false, "error", res.error()));
        }
        return ResponseEntity.ok(Map.of("ok", true, "deviceId", res.deviceId(), "token", res.token()));
    }

    @GetMapping("/ice-servers")
    public ResponseEntity<?> iceServers(@RequestParam(required = false) String deviceId, HttpServletRequest request) {
        String ip = ipResolver.resolve(request);
        if (!rateLimiter.allow("ip:" + ip, "ice-servers", 60, 60_000)) {
            return ResponseEntity.status(429).body(Map.of("error", "Too many ICE configuration requests."));
        }
        // In production (non-LAN mode), require a valid authenticated device token to prevent TURN relay abuse
        if (!props.allowPrivateLanOrigins()) {
            var auth = deviceAuth.authenticate(request, deviceId);
            if (!auth.ok()) return unauthorized(auth);
        }
        return ResponseEntity.ok(iceConfig.buildClientIceConfig());
    }

    @GetMapping("/network-info")
    public ResponseEntity<?> networkInfo(HttpServletRequest request) {
        if (!props.allowPrivateLanOrigins()) {
            return ResponseEntity.status(404).body(Map.of("error", "Endpoint disabled in production."));
        }
        String ipAddr = ipResolver.resolve(request);
        if (!rateLimiter.allow("ip:" + ipAddr, "network-info", 30, 60_000)) {
            return ResponseEntity.status(429).body(Map.of("error", "Too many requests."));
        }
        List<Map<String, Object>> found = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface ni = ifaces.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                String lower = (ni.getDisplayName() + " " + ni.getName()).toLowerCase();
                boolean isVirtual = lower.contains("wsl") || lower.contains("hyper-v")
                        || lower.contains("virtualbox") || lower.contains("vmware")
                        || lower.contains("docker") || lower.contains("vethernet");
                boolean isWifi = lower.contains("wi-fi") || lower.contains("wifi") || lower.contains("wlan");
                int priority = isWifi ? 0 : isVirtual ? 2 : 1;
                Enumeration<InetAddress> addrs = ni.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String ip = addr.getHostAddress();
                        if (ip.startsWith("192.168.56.")) priority = 2;
                        found.add(Map.of("name", ni.getDisplayName(), "address", ip, "priority", priority));
                    }
                }
            }
        } catch (Exception ignored) {}
        found.sort(Comparator.comparingInt(m -> (Integer) m.get("priority")));
        List<Map<String, String>> addresses = found.stream()
                .map(m -> Map.of("name", (String) m.get("name"), "address", (String) m.get("address")))
                .toList();
        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("port", props.frontendPort());
        resp.put("addresses", addresses);
        resp.put("primaryIp", addresses.isEmpty() ? null : addresses.get(0).get("address"));
        return ResponseEntity.ok(resp);
    }

    @GetMapping("/stats")
    public ResponseEntity<?> stats(@RequestParam String deviceId, HttpServletRequest request) {
        var auth = deviceAuth.authenticate(request, deviceId);
        if (!auth.ok()) return unauthorized(auth);
        return ResponseEntity.ok(metadata.stats(auth.deviceId()));
    }

    @GetMapping("/transfers")
    public ResponseEntity<?> listTransfers(@RequestParam String deviceId, HttpServletRequest request) {
        var auth = deviceAuth.authenticate(request, deviceId);
        if (!auth.ok()) return unauthorized(auth);
        return ResponseEntity.ok(metadata.listTransfers(auth.deviceId()));
    }

    @PostMapping("/transfers")
    public ResponseEntity<?> saveTransfer(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        String ip = ipResolver.resolve(request);
        if (!rateLimiter.allow("ip:" + ip, "transfers-post", 120, 60_000)) {
            return ResponseEntity.status(429).body(Map.of("ok", false, "error", "Too many transfer log requests."));
        }
        String claimed = asStr(body.get("deviceId"));
        var auth = deviceAuth.authenticate(request, claimed);
        if (!auth.ok()) return unauthorized(auth);
        Map<String, Object> safeBody = new HashMap<>(body);
        safeBody.put("deviceId", auth.deviceId());
        try {
            return ResponseEntity.ok(metadata.saveTransfer(safeBody));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of("ok", false, "error", e.getMessage()));
        }
    }

    @DeleteMapping("/transfers")
    public ResponseEntity<?> clearTransfers(@RequestParam String deviceId, HttpServletRequest request) {
        var auth = deviceAuth.authenticate(request, deviceId);
        if (!auth.ok()) return unauthorized(auth);
        metadata.clearTransfers(auth.deviceId());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/trusted-devices")
    public ResponseEntity<?> listTrusted(@RequestParam String ownerDeviceId, HttpServletRequest request) {
        var auth = deviceAuth.authenticate(request, ownerDeviceId);
        if (!auth.ok()) return unauthorized(auth);
        return ResponseEntity.ok(metadata.listTrusted(auth.deviceId()));
    }

    @PostMapping("/trusted-devices")
    public ResponseEntity<?> trustDevice(@RequestParam String ownerDeviceId,
                                         @RequestBody Map<String, Object> body,
                                         HttpServletRequest request) {
        var auth = deviceAuth.authenticate(request, ownerDeviceId);
        if (!auth.ok()) return unauthorized(auth);
        try {
            return ResponseEntity.ok(metadata.trustDevice(auth.deviceId(), body));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/trusted-devices/{trustedDeviceId}")
    public ResponseEntity<?> untrustDevice(@RequestParam String ownerDeviceId,
                                           @PathVariable String trustedDeviceId,
                                           HttpServletRequest request) {
        var auth = deviceAuth.authenticate(request, ownerDeviceId);
        if (!auth.ok()) return unauthorized(auth);
        metadata.untrustDevice(auth.deviceId(), trustedDeviceId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/security-events")
    public ResponseEntity<?> listEvents(@RequestParam String deviceId, HttpServletRequest request) {
        var auth = deviceAuth.authenticate(request, deviceId);
        if (!auth.ok()) return unauthorized(auth);
        return ResponseEntity.ok(metadata.listEvents(auth.deviceId()));
    }

    @PostMapping("/security-events")
    public ResponseEntity<?> logEvent(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        String ip = ipResolver.resolve(request);
        if (!rateLimiter.allow("ip:" + ip, "events-post", 120, 60_000)) {
            return ResponseEntity.status(429).body(Map.of("ok", false, "error", "Too many event requests."));
        }
        var auth = deviceAuth.authenticate(request, asStr(body.get("deviceId")));
        if (!auth.ok()) return unauthorized(auth);
        return ResponseEntity.ok(metadata.logEvent(auth.deviceId(), asStr(body.get("type")),
                asStr(body.get("title")), asStr(body.get("detail")), asStr(body.get("severity"))));
    }

    @DeleteMapping("/security-events")
    public ResponseEntity<?> clearEvents(@RequestParam String deviceId, HttpServletRequest request) {
        var auth = deviceAuth.authenticate(request, deviceId);
        if (!auth.ok()) return unauthorized(auth);
        metadata.clearEvents(auth.deviceId());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/contact")
    public ResponseEntity<?> submitContact(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        String ip = ipResolver.resolve(request);
        if (!rateLimiter.allow("ip:" + ip, "contact-post", 10, 300_000)) {
            return ResponseEntity.status(429).body(Map.of("ok", false, "error", "Too many messages. Please try again later."));
        }
        try {
            var saved = metadata.saveContact(body);
            return ResponseEntity.ok(Map.of("ok", true, "id", saved.getId(), "message", "Thank you! Your message has been received."));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", e.getMessage()));
        }
    }

    @GetMapping("/contact")
    public ResponseEntity<?> listContacts(@RequestHeader(value = "X-Admin-Key", required = false) String adminKey) {
        if (!isValidAdminKey(adminKey)) {
            return ResponseEntity.status(403).body(Map.of("ok", false, "error", "Admin authorization required."));
        }
        return ResponseEntity.ok(metadata.listContacts());
    }

    private boolean isValidAdminKey(String adminKey) {
        String configured = props.adminApiKey();
        return configured != null && !configured.isBlank() && adminKey != null
                && MessageDigest.isEqual(configured.getBytes(StandardCharsets.UTF_8), adminKey.getBytes(StandardCharsets.UTF_8));
    }

    private ResponseEntity<Map<String, Object>> unauthorized(DeviceAuthService.AuthResult auth) {
        return ResponseEntity.status(auth.statusCode()).body(Map.of("ok", false, "error", auth.error()));
    }

    private static String asStr(Object o) { return o instanceof String s ? s : null; }
}
