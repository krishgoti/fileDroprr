package com.xenderneo.config;

import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * Fails fast on startup under the "prod" profile if critical security invariants
 * are missing, weak, or left as placeholder values from .env.example.
 */
@Component
@Profile("prod")
public class ProdConfigValidator {
    private static final Logger log = LoggerFactory.getLogger(ProdConfigValidator.class);
    private static final int MIN_SECRET_LENGTH = 16;

    private final AppProperties props;

    public ProdConfigValidator(AppProperties props) {
        this.props = props;
    }

    @PostConstruct
    public void validate() {
        validate(props);
    }

    static void validate(AppProperties props) {
        if (props.allowPrivateLanOrigins()) {
            throw new IllegalStateException(
                    "Production startup blocked: xenderneo.allow-private-lan-origins must be false in prod profile.");
        }
        if (props.parsedAllowedOrigins().isEmpty()) {
            throw new IllegalStateException(
                    "Production startup blocked: XENDERNEO_CORS_ALLOWED_ORIGINS must specify at least one HTTPS origin.");
        }
        for (String origin : props.parsedAllowedOrigins()) {
            if (!origin.startsWith("https://")) {
                throw new IllegalStateException(
                        "Production startup blocked: CORS origin must use https:// in prod profile: " + origin);
            }
        }
        requireStrongSecret("XENDERNEO_ADMIN_API_KEY", props.adminApiKey());

        if (props.parsedTurnUrls().isEmpty()) {
            log.warn("TURN relay is not configured (XENDERNEO_TURN_URLS is empty). Cross-network transfers behind symmetric NAT may fail.");
        } else if (props.turnSharedSecret() != null && !props.turnSharedSecret().isBlank()) {
            requireStrongSecret("XENDERNEO_TURN_SHARED_SECRET", props.turnSharedSecret());
        } else if (props.hasStaticTurnCredentials()) {
            if (props.turnUsername().contains("REPLACE_WITH_") || props.turnCredential().contains("REPLACE_WITH_")) {
                throw new IllegalStateException(
                        "Production startup blocked: XENDERNEO_TURN_USERNAME / XENDERNEO_TURN_CREDENTIAL must not be placeholders.");
            }
        } else {
            throw new IllegalStateException(
                    "Production startup blocked: XENDERNEO_TURN_URLS requires either XENDERNEO_TURN_SHARED_SECRET "
                            + "or both XENDERNEO_TURN_USERNAME and XENDERNEO_TURN_CREDENTIAL.");
        }
    }

    private static void requireStrongSecret(String name, String value) {
        if (value == null || value.isBlank()) {
            throw new IllegalStateException("Production startup blocked: " + name + " must be set in prod profile.");
        }
        String trimmed = value.trim();
        if (trimmed.contains("REPLACE_WITH_") || trimmed.length() < MIN_SECRET_LENGTH) {
            throw new IllegalStateException(
                    "Production startup blocked: " + name + " must be a strong non-placeholder secret (at least "
                            + MIN_SECRET_LENGTH + " characters).");
        }
    }
}
