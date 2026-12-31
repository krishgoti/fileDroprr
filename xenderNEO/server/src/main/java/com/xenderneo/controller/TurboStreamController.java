package com.xenderneo.controller;

import com.xenderneo.config.AppProperties;
import com.xenderneo.config.ClientIpResolver;
import com.xenderneo.service.RateLimiterService;
import com.xenderneo.service.SessionService;
import com.xenderneo.service.TurboStreamService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * Optional high-speed LAN HTTP RAM stream bridge (zero disk writes).
 * Enforces:
 * - Active, non-expired session membership
 * - Declared fileId membership (rejects undeclared file IDs)
 * - Strict sender-only PUT and receiver-only GET role tokens
 * - Server-authoritative filename, MIME type, and exact byte count
 * - Single upload / single download exclusivity and concurrent stream limits
 */
@RestController
@RequestMapping("/api/turbo")
public class TurboStreamController {
    private final SessionService sessions;
    private final TurboStreamService turbo;
    private final RateLimiterService rateLimiter;
    private final ClientIpResolver ipResolver;
    private final AppProperties props;

    public TurboStreamController(SessionService sessions, TurboStreamService turbo,
                                 RateLimiterService rateLimiter, ClientIpResolver ipResolver,
                                 AppProperties props) {
        this.sessions = sessions;
        this.turbo = turbo;
        this.rateLimiter = rateLimiter;
        this.ipResolver = ipResolver;
        this.props = props;
    }

    private String resolveHeaderToken(HttpServletRequest request) {
        String header = request.getHeader("X-Turbo-Token");
        return (header != null && !header.isBlank()) ? header.trim() : null;
    }

    /**
     * Issues a single-use, 60-second download ticket for browser-native streaming downloads
     * so reusable receiver Turbo tokens are never placed in URL query strings.
     */
    @PostMapping("/{code}/{fileId}/ticket")
    public ResponseEntity<Map<String, Object>> createDownloadTicket(
            @PathVariable String code,
            @PathVariable String fileId,
            HttpServletRequest request
    ) {
        String ip = ipResolver.resolve(request);
        if (!rateLimiter.allow("ip:" + ip, "turbo-ticket", 60, 60_000)) {
            return ResponseEntity.status(429).body(Map.of("ok", false, "error", "Too many ticket requests."));
        }
        SessionService.ActiveSession session = sessions.getByCode(code);
        if (session == null || session.isExpired()) {
            return ResponseEntity.status(404).body(Map.of("ok", false, "error", "Session expired or not found."));
        }
        if (!session.isValidReceiverToken(resolveHeaderToken(request))) {
            return ResponseEntity.status(403).body(Map.of("ok", false, "error", "Receiver authorization required."));
        }
        SessionService.FileMeta declared = session.findFile(fileId);
        if (declared == null) {
            return ResponseEntity.status(404).body(Map.of("ok", false, "error", "File ID not declared in this session."));
        }
        String ticket = turbo.issueDownloadTicket(session.code, declared.id());
        return ResponseEntity.ok(Map.of("ok", true, "ticket", ticket));
    }

    /**
     * Reports the server-side outcome of a Turbo RAM stream (lets browser-native
     * > 150 MB downloads verify exact delivered bytes instead of assuming success).
     */
    @GetMapping("/{code}/{fileId}/status")
    public ResponseEntity<Map<String, Object>> streamStatus(
            @PathVariable String code,
            @PathVariable String fileId,
            HttpServletRequest request
    ) {
        String ip = ipResolver.resolve(request);
        if (!rateLimiter.allow("ip:" + ip, "turbo-status", 120, 60_000)) {
            return ResponseEntity.status(429).body(Map.of("ok", false, "error", "Too many status requests."));
        }
        SessionService.ActiveSession session = sessions.getByCode(code);
        if (session == null || session.isExpired()) {
            return ResponseEntity.status(404).body(Map.of("ok", false, "error", "Session expired or not found."));
        }
        String token = resolveHeaderToken(request);
        if (!session.isValidReceiverToken(token) && !session.isValidSenderToken(token)) {
            return ResponseEntity.status(403).body(Map.of("ok", false, "error", "Authorization required."));
        }
        TurboStreamService.StreamOutcome outcome = turbo.getOutcome(session.code, fileId);
        if (outcome == null) {
            return ResponseEntity.ok(Map.of("ok", true, "state", "UNKNOWN", "downloadedBytes", 0L, "expectedSize", 0L));
        }
        Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("ok", true);
        body.put("state", outcome.state());
        body.put("downloadedBytes", outcome.downloadedBytes());
        body.put("expectedSize", outcome.expectedSize());
        if (outcome.reason() != null) body.put("reason", outcome.reason());
        return ResponseEntity.ok(body);
    }

    @PutMapping("/{code}/{fileId}")
    public ResponseEntity<Map<String, Object>> upload(
            @PathVariable String code,
            @PathVariable String fileId,
            HttpServletRequest request
    ) {
        String ip = ipResolver.resolve(request);
        if (!rateLimiter.allow("ip:" + ip, "turbo-up", 60, 60_000)) {
            return ResponseEntity.status(429).body(Map.of("ok", false, "error", "Too many transfer requests."));
        }
        SessionService.ActiveSession session = sessions.getByCode(code);
        if (session == null || session.isExpired()) {
            return ResponseEntity.status(404).body(Map.of("ok", false, "error", "Session expired or not found."));
        }
        if (!session.isValidSenderToken(resolveHeaderToken(request))) {
            return ResponseEntity.status(403).body(Map.of("ok", false, "error", "Sender authorization required."));
        }
        SessionService.FileMeta declared = session.findFile(fileId);
        if (declared == null) {
            return ResponseEntity.status(404).body(Map.of("ok", false, "error", "File ID not declared in this session."));
        }
        if (declared.size() > props.maxFileSizeBytes()) {
            return ResponseEntity.status(413).body(Map.of("ok", false, "error", "File exceeds maximum allowed size."));
        }
        long contentLen = request.getContentLengthLong();
        if (contentLen >= 0 && contentLen != declared.size()) {
            return ResponseEntity.status(400).body(Map.of("ok", false, "error", "Upload size does not match declared file size."));
        }

        TurboStreamService.StreamPipe pipe;
        try {
            pipe = turbo.getOrCreate(session.code, declared.id(), declared.name(), declared.type(), declared.size());
        } catch (TurboStreamService.StreamCapacityException e) {
            return ResponseEntity.status(503).body(Map.of("ok", false, "error", e.getMessage()));
        }

        long startNs = System.nanoTime();
        try {
            long bytes = turbo.pumpUpload(pipe, request.getInputStream(), session);
            double durationSec = Math.max((System.nanoTime() - startNs) / 1_000_000_000.0, 0.01);
            return ResponseEntity.ok(Map.of("ok", true, "bytes", bytes, "durationSec", durationSec));
        } catch (TurboStreamService.StreamConflictException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("ok", false, "error", e.getMessage()));
        } catch (TurboStreamService.ByteCountMismatchException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("ok", false, "error", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(499).body(Map.of("ok", false, "error", "Upload interrupted."));
        }
    }

    private static final class ApiErrorException extends RuntimeException {
        final HttpStatus status;
        ApiErrorException(HttpStatus status, String message) {
            super(message);
            this.status = status;
        }
    }

    @ExceptionHandler(ApiErrorException.class)
    public ResponseEntity<Map<String, Object>> handleApiError(ApiErrorException ex) {
        return ResponseEntity.status(ex.status).body(Map.of("ok", false, "error", ex.getMessage()));
    }

    @GetMapping("/{code}/{fileId}")
    public ResponseEntity<StreamingResponseBody> download(
            @PathVariable String code,
            @PathVariable String fileId,
            @RequestParam(required = false) String ticket,
            HttpServletRequest request,
            HttpServletResponse response
    ) {
        String ip = ipResolver.resolve(request);
        if (!rateLimiter.allow("ip:" + ip, "turbo-dn", 60, 60_000)) {
            throw new ApiErrorException(HttpStatus.TOO_MANY_REQUESTS, "Too many download requests.");
        }
        SessionService.ActiveSession session = sessions.getByCode(code);
        if (session == null || session.isExpired()) {
            throw new ApiErrorException(HttpStatus.NOT_FOUND, "Session expired or not found.");
        }
        SessionService.FileMeta declared = session.findFile(fileId);
        if (declared == null) {
            throw new ApiErrorException(HttpStatus.NOT_FOUND, "File ID not declared in this session.");
        }
        // Accept X-Turbo-Token header OR single-use download ticket (never reusable query-string token)
        String headerToken = resolveHeaderToken(request);
        boolean authorized = headerToken != null
                ? session.isValidReceiverToken(headerToken)
                : turbo.consumeDownloadTicket(ticket, session.code, declared.id());
        if (!authorized) {
            throw new ApiErrorException(HttpStatus.FORBIDDEN, "Receiver authorization required.");
        }

        TurboStreamService.StreamPipe pipe;
        try {
            pipe = turbo.getOrCreate(session.code, declared.id(), declared.name(), declared.type(), declared.size());
        } catch (TurboStreamService.StreamCapacityException e) {
            throw new ApiErrorException(HttpStatus.SERVICE_UNAVAILABLE, e.getMessage());
        }

        // Atomically claim download exclusivity BEFORE committing HTTP 200 streaming headers
        if (!turbo.claimDownload(pipe)) {
            throw new ApiErrorException(HttpStatus.CONFLICT, "A download is already active for this file.");
        }

        // Use server-declared filename, MIME type, and size (never trust client query params)
        String safeName = URLEncoder.encode(declared.name(), StandardCharsets.UTF_8).replace("+", "%20");
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        response.setHeader("X-Accel-Buffering", "no");

        StreamingResponseBody body = out -> {
            try {
                turbo.pumpClaimedDownload(pipe, out, session);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        };

        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename*=UTF-8''" + safeName)
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .contentLength(declared.size())
                .body(body);
    }
}
