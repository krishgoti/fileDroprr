package com.xenderneo.service;

import com.xenderneo.domain.DeviceEntity;
import com.xenderneo.repository.DeviceRepository;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;

/**
 * Server-verified device identity service.
 * Issues cryptographically random 256-bit bearer credentials per device and stores
 * ONLY their SHA-256 hash in the database (never raw tokens).
 * Client-supplied deviceId parameters are NEVER trusted as proof of ownership.
 */
@Service
public class DeviceAuthService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final DeviceRepository deviceRepo;

    public record AuthResult(boolean ok, String deviceId, String token, String error, int statusCode) {}

    public DeviceAuthService(DeviceRepository deviceRepo) {
        this.deviceRepo = deviceRepo;
    }

    @Transactional
    public AuthResult issueOrVerify(String rawDeviceId, String rawName, String rawType, String rawPlatform, String presentedToken) {
        String deviceId = Sanitizer.text(rawDeviceId, 64, "");
        if (deviceId.isEmpty()) {
            return new AuthResult(false, null, null, "Valid deviceId is required.", 400);
        }
        String name = Sanitizer.text(rawName, 40, "fileDroprr Device");
        String type = Sanitizer.deviceType(rawType);
        String platform = Sanitizer.text(rawPlatform, 40, "Browser");
        Instant now = Instant.now();

        Optional<DeviceEntity> existingOpt = deviceRepo.findById(deviceId);
        if (existingOpt.isPresent()) {
            DeviceEntity existing = existingOpt.get();
            String storedHash = existing.getAuthTokenHash();
            if (storedHash != null && !storedHash.isBlank()) {
                // Existing credentialed device: MUST prove ownership with matching token!
                if (!matchesToken(presentedToken, storedHash)) {
                    return new AuthResult(false, null, null, "Device credential mismatch.", 403);
                }
                existing.setName(name);
                existing.setDeviceType(type);
                existing.setPlatform(platform);
                existing.setLastSeenAt(now);
                deviceRepo.save(existing);
                return new AuthResult(true, deviceId, presentedToken.trim(), null, 200);
            }
            // Legacy pre-V4 row with no auth hash yet -> bind a fresh credential securely
            String freshToken = generateToken();
            existing.setAuthTokenHash(hashToken(freshToken));
            existing.setName(name);
            existing.setDeviceType(type);
            existing.setPlatform(platform);
            existing.setLastSeenAt(now);
            deviceRepo.save(existing);
            return new AuthResult(true, deviceId, freshToken, null, 200);
        }

        String freshToken = generateToken();
        DeviceEntity entity = new DeviceEntity(deviceId, name, type, platform, now);
        entity.setAuthTokenHash(hashToken(freshToken));
        deviceRepo.save(entity);
        return new AuthResult(true, deviceId, freshToken, null, 200);
    }

    /**
     * Authenticates a metadata API request and returns the server-verified deviceId.
     * Rejects requests missing a valid token or claiming a different deviceId.
     */
    public AuthResult authenticate(HttpServletRequest request, String claimedDeviceId) {
        String token = extractToken(request);
        if (token == null || token.isBlank()) {
            return new AuthResult(false, null, null, "Device authentication token is required.", 401);
        }
        String safeClaim = Sanitizer.text(claimedDeviceId, 64, "");
        if (safeClaim.isEmpty()) {
            return new AuthResult(false, null, null, "deviceId is required.", 400);
        }
        Optional<DeviceEntity> opt = deviceRepo.findById(safeClaim);
        if (opt.isEmpty() || opt.get().getAuthTokenHash() == null || !matchesToken(token, opt.get().getAuthTokenHash())) {
            return new AuthResult(false, null, null, "Unauthorized device access.", 403);
        }
        return new AuthResult(true, opt.get().getDeviceId(), null, null, 200);
    }

    public static String extractToken(HttpServletRequest request) {
        if (request == null) return null;
        String header = request.getHeader("X-Device-Token");
        if (header != null && !header.isBlank()) return header.trim();
        String auth = request.getHeader("Authorization");
        if (auth != null && auth.startsWith("Bearer ")) {
            String bearer = auth.substring(7).trim();
            if (!bearer.isEmpty()) return bearer;
        }
        return null;
    }

    public static String generateToken() {
        byte[] bytes = new byte[32]; // 256 bits
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public static String hashToken(String rawToken) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(rawToken.trim().getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    public static boolean matchesToken(String presentedToken, String storedHexHash) {
        if (presentedToken == null || presentedToken.isBlank() || storedHexHash == null || storedHexHash.isBlank()) {
            return false;
        }
        byte[] expected = storedHexHash.toLowerCase().getBytes(StandardCharsets.UTF_8);
        byte[] actual = hashToken(presentedToken).getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(expected, actual);
    }
}
