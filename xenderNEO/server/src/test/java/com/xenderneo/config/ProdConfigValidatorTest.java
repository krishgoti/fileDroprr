package com.xenderneo.config;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ProdConfigValidatorTest {
    private static AppProperties props(
            boolean allowPrivateLan,
            String corsOrigins,
            String turnUrls,
            String turnSecret,
            String adminKey
    ) {
        return props(allowPrivateLan, corsOrigins, turnUrls, turnSecret, adminKey, "", "");
    }

    private static AppProperties props(
            boolean allowPrivateLan,
            String corsOrigins,
            String turnUrls,
            String turnSecret,
            String adminKey,
            String turnUsername,
            String turnCredential
    ) {
        return new AppProperties(
                900, 500, 200, 2147483648L, 5368709120L, 16, 500, 131072,
                allowPrivateLan, true, corsOrigins, 5173,
                "stun:stun.l.google.com:19302", turnUrls, turnSecret, 600, adminKey,
                turnUsername, turnCredential
        );
    }

    @Test
    void acceptsStrongHttpsProductionConfig() {
        assertDoesNotThrow(() -> ProdConfigValidator.validate(props(
                false,
                "https://share.example.com",
                "turn:turn.example.com:3478?transport=udp",
                "0123456789abcdef0123456789abcdef",
                "fedcba9876543210fedcba9876543210"
        )));
    }

    @Test
    void rejectsPrivateLanOrHttpCorsInProd() {
        assertThrows(IllegalStateException.class, () -> ProdConfigValidator.validate(props(
                true, "https://share.example.com", "", "", "fedcba9876543210fedcba9876543210"
        )));
        assertThrows(IllegalStateException.class, () -> ProdConfigValidator.validate(props(
                false, "", "", "", "fedcba9876543210fedcba9876543210"
        )));
        assertThrows(IllegalStateException.class, () -> ProdConfigValidator.validate(props(
                false, "http://share.example.com", "", "", "fedcba9876543210fedcba9876543210"
        )));
    }

    @Test
    void rejectsPlaceholderOrShortSecretsInProd() {
        assertThrows(IllegalStateException.class, () -> ProdConfigValidator.validate(props(
                false, "https://share.example.com", "", "", "REPLACE_WITH_32_BYTE_RANDOM_HEX_KEY"
        )));
        assertThrows(IllegalStateException.class, () -> ProdConfigValidator.validate(props(
                false, "https://share.example.com", "", "", "short"
        )));
        assertThrows(IllegalStateException.class, () -> ProdConfigValidator.validate(props(
                false, "https://share.example.com",
                "turn:turn.example.com:3478?transport=udp", "weak",
                "fedcba9876543210fedcba9876543210"
        )));
    }

    @Test
    void acceptsManagedStaticTurnCredentialsAndRejectsPartial() {
        assertDoesNotThrow(() -> ProdConfigValidator.validate(props(
                false, "https://share.example.com",
                "turn:global.relay.metered.ca:80", "",
                "fedcba9876543210fedcba9876543210",
                "relay-user", "relay-pass"
        )));
        assertThrows(IllegalStateException.class, () -> ProdConfigValidator.validate(props(
                false, "https://share.example.com",
                "turn:global.relay.metered.ca:80", "",
                "fedcba9876543210fedcba9876543210",
                "relay-user", ""
        )));
    }
}
