package com.xenderneo.controller;

import com.xenderneo.config.ClientIpResolver;
import com.xenderneo.service.PresenceService;
import com.xenderneo.service.RateLimiterService;
import com.xenderneo.ws.SignalingWebSocketHandler;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.async.DeferredResult;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Authenticated HTTP long-polling signaling fallback for networks/proxies blocking WebSockets.
 * Uses non-blocking DeferredResult waiters so idle polls never exhaust Tomcat worker threads.
 * Enforces per-IP open rate limits, per-IP and global client caps, CSPRNG bearer credentials
 * (hashed at rest), and a single active long-poll request per client.
 */
@RestController
@RequestMapping("/api/signal")
public class SignalingHttpController {
    private static final long LONG_POLL_TIMEOUT_MS = 10_000L;

    private final PresenceService presence;
    private final SignalingWebSocketHandler router;
    private final RateLimiterService rateLimiter;
    private final ClientIpResolver ipResolver;

    public SignalingHttpController(PresenceService presence, SignalingWebSocketHandler router,
                                   RateLimiterService rateLimiter, ClientIpResolver ipResolver) {
        this.presence = presence;
        this.router = router;
        this.rateLimiter = rateLimiter;
        this.ipResolver = ipResolver;
    }

    private String resolveToken(HttpServletRequest request) {
        String header = request.getHeader("X-Signal-Token");
        if (header != null && !header.isBlank()) return header.trim();
        String auth = request.getHeader("Authorization");
        if (auth != null && auth.startsWith("Bearer ")) {
            String bearer = auth.substring(7).trim();
            if (!bearer.isEmpty()) return bearer;
        }
        return null;
    }

    @PostMapping("/open")
    public ResponseEntity<Map<String, Object>> open(HttpServletRequest request) {
        String ip = ipResolver.resolve(request);
        if (!rateLimiter.allow("ip:" + ip, "signal-open", 20, 60_000)) {
            return ResponseEntity.status(429).body(Map.of("ok", false, "error", "Too many signaling sessions opened."));
        }
        String clientId = "http-" + UUID.randomUUID();
        var res = presence.openHttpClient(clientId, ip);
        if (!res.ok()) {
            return ResponseEntity.status(503).body(Map.of("ok", false, "error", res.error()));
        }
        return ResponseEntity.ok(Map.of(
                "ok", true,
                "clientId", res.clientId(),
                "token", res.token(),
                "transport", "http-poll"
        ));
    }

    @PostMapping("/send")
    public ResponseEntity<Map<String, Object>> send(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        String clientId = body.get("clientId") instanceof String s ? s : null;
        if (clientId == null || !presence.isHttpClient(clientId)) {
            return ResponseEntity.status(404).body(Map.of("ok", false, "error", "Signaling session expired."));
        }
        if (!presence.verifyHttpCredential(clientId, resolveToken(request))) {
            return ResponseEntity.status(401).body(Map.of("ok", false, "error", "Invalid signaling credential."));
        }
        presence.touchHttpClient(clientId);
        Map<String, Object> ack = router.routeMessage(clientId, body, true);
        return ResponseEntity.ok(ack != null ? ack : Map.of("ok", true));
    }

    @GetMapping("/poll")
    public DeferredResult<ResponseEntity<Map<String, Object>>> poll(@RequestParam String clientId, HttpServletRequest request) {
        DeferredResult<ResponseEntity<Map<String, Object>>> deferred = new DeferredResult<>(
                LONG_POLL_TIMEOUT_MS,
                ResponseEntity.ok(Map.of("ok", true, "events", List.of()))
        );
        if (clientId == null || !presence.isHttpClient(clientId)) {
            deferred.setResult(ResponseEntity.status(404).body(Map.of("ok", false, "events", List.of())));
            return deferred;
        }
        if (!presence.verifyHttpCredential(clientId, resolveToken(request))) {
            deferred.setResult(ResponseEntity.status(401).body(Map.of("ok", false, "error", "Invalid signaling credential.", "events", List.of())));
            return deferred;
        }
        if (!presence.tryAcquirePoll(clientId)) {
            deferred.setResult(ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("ok", false, "error", "Another poll is already active for this client.", "events", List.of())));
            return deferred;
        }
        deferred.onCompletion(() -> {
            presence.touchHttpClient(clientId);
            presence.releasePoll(clientId);
        });
        deferred.onTimeout(() -> {
            presence.touchHttpClient(clientId);
            presence.releasePoll(clientId);
        });
        deferred.onError(t -> presence.releasePoll(clientId));

        List<Map<String, Object>> immediate = presence.drainHttpEvents(clientId);
        if (!immediate.isEmpty()) {
            deferred.setResult(ResponseEntity.ok(Map.of("ok", true, "events", immediate)));
            return deferred;
        }
        presence.registerHttpWaiter(clientId, deferred);
        return deferred;
    }

    @PostMapping("/close")
    public ResponseEntity<Map<String, Object>> close(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        String clientId = body.get("clientId") instanceof String s ? s : null;
        if (clientId == null || !presence.isHttpClient(clientId)) {
            return ResponseEntity.ok(Map.of("ok", true));
        }
        if (!presence.verifyHttpCredential(clientId, resolveToken(request))) {
            return ResponseEntity.status(401).body(Map.of("ok", false, "error", "Invalid signaling credential."));
        }
        router.disconnectPeer(clientId);
        return ResponseEntity.ok(Map.of("ok", true));
    }
}
