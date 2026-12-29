package com.xenderneo;

import com.xenderneo.config.AppProperties;
import com.xenderneo.service.IceConfigService;
import org.junit.jupiter.api.Test;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class IceConfigServiceTest {

    private AppProperties props(String stun, String turn, String secret, long ttl) {
        return new AppProperties(900, 500, 200, 2147483648L, 5368709120L, 16, 500, 131072, true, false, "", 5173, stun, turn, secret, ttl, "");
    }

    @Test
    @SuppressWarnings("unchecked")
    void generatesValidEphemeralHmacSha1TurnCredentialsWithoutLeakingSecret() throws Exception {
        String secret = "super-secret-turn-key-for-unit-test";
        IceConfigService svc = new IceConfigService(props(
                "stun:stun.l.google.com:19302",
                "turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349?transport=tcp",
                secret,
                600
        ));

        Map<String, Object> cfg = svc.buildClientIceConfig();
        assertEquals("stun+turn", cfg.get("mode"));
        assertEquals(true, cfg.get("turnConfigured"));
        assertEquals(600L, cfg.get("ttlSeconds"));
        assertFalse(cfg.toString().contains(secret), "TURN shared secret must never be exposed!");

        List<Map<String, Object>> servers = (List<Map<String, Object>>) cfg.get("iceServers");
        assertEquals(2, servers.size());

        Map<String, Object> turn = servers.get(1);
        String username = (String) turn.get("username");
        String credential = (String) turn.get("credential");
        long expiry = Long.parseLong(username.split(":")[0]);
        assertTrue(expiry > Instant.now().getEpochSecond() + 500);

        Mac mac = Mac.getInstance("HmacSHA1");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA1"));
        String expected = Base64.getEncoder().encodeToString(mac.doFinal(username.getBytes(StandardCharsets.UTF_8)));
        assertEquals(expected, credential);
    }

    @Test
    void returnsStunOnlyWhenTurnSecretMissingAndLanOnlyWhenBothEmpty() {
        var stunOnly = new IceConfigService(props("stun:stun.l.google.com:19302", "turn:turn.example.com:3478", "", 600))
                .buildClientIceConfig();
        assertEquals("stun-only", stunOnly.get("mode"));
        assertEquals(false, stunOnly.get("turnConfigured"));

        var lanOnly = new IceConfigService(props("", "", "", 600)).buildClientIceConfig();
        assertEquals("lan-only", lanOnly.get("mode"));
        assertEquals(false, lanOnly.get("turnConfigured"));
    }
}
