package com.xenderneo.service;

import com.xenderneo.config.AppProperties;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;

/**
 * Generates WebRTC ICE server configuration with short-lived, RFC/coturn-compatible
 * HMAC-SHA1 TURN credentials. Never exposes the TURN shared secret to clients.
 */
@Service
public class IceConfigService {
    private static final String HMAC_ALGO = "HmacSHA1";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final AppProperties props;

    public IceConfigService(AppProperties props) {
        this.props = props;
    }

    public Map<String, Object> buildClientIceConfig() {
        List<Map<String, Object>> iceServers = new ArrayList<>();
        List<String> stunUrls = props.parsedStunUrls().stream()
                .filter(u -> u.startsWith("stun:"))
                .toList();
        if (!stunUrls.isEmpty()) {
            iceServers.add(Map.of("urls", stunUrls));
        }

        List<String> turnUrls = props.parsedTurnUrls().stream()
                .filter(u -> u.startsWith("turn:") || u.startsWith("turns:"))
                .toList();
        String secret = props.turnSharedSecret();
        boolean ephemeralTurn = !turnUrls.isEmpty() && secret != null && !secret.isBlank();
        boolean staticTurn = !turnUrls.isEmpty() && !ephemeralTurn && props.hasStaticTurnCredentials();
        boolean turnConfigured = ephemeralTurn || staticTurn;
        long ttl = Math.max(60L, Math.min(props.turnTtlSeconds(), 3600L));
        long expiresAtEpochSec = Instant.now().getEpochSecond() + ttl;

        if (ephemeralTurn) {
            String username = generateTurnUsername(expiresAtEpochSec);
            String credential = computeTurnCredential(username, secret);
            Map<String, Object> turnEntry = new LinkedHashMap<>();
            turnEntry.put("urls", turnUrls);
            turnEntry.put("username", username);
            turnEntry.put("credential", credential);
            iceServers.add(turnEntry);
        } else if (staticTurn) {
            Map<String, Object> turnEntry = new LinkedHashMap<>();
            turnEntry.put("urls", turnUrls);
            turnEntry.put("username", props.turnUsername().trim());
            turnEntry.put("credential", props.turnCredential().trim());
            iceServers.add(turnEntry);
        }

        String mode = turnConfigured ? "stun+turn" : (!stunUrls.isEmpty() ? "stun-only" : "lan-only");
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("iceServers", iceServers);
        response.put("mode", mode);
        response.put("turnConfigured", turnConfigured);
        response.put("ttlSeconds", ephemeralTurn ? ttl : 0L);
        response.put("expiresAt", ephemeralTurn ? expiresAtEpochSec * 1000L : 0L);
        return response;
    }

    public static String generateTurnUsername(long expiresAtEpochSec) {
        byte[] nonce = new byte[6];
        RANDOM.nextBytes(nonce);
        String tag = HexFormat.of().formatHex(nonce);
        return expiresAtEpochSec + ":neo-" + tag;
    }

    public static String computeTurnCredential(String username, String sharedSecret) {
        try {
            Mac mac = Mac.getInstance(HMAC_ALGO);
            mac.init(new SecretKeySpec(sharedSecret.getBytes(StandardCharsets.UTF_8), HMAC_ALGO));
            byte[] sig = mac.doFinal(username.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(sig);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to derive ephemeral TURN credential", e);
        }
    }
}
