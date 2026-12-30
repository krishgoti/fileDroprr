package com.xenderneo.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.Arrays;
import java.util.List;

@ConfigurationProperties(prefix = "xenderneo")
public record AppProperties(
        long sessionTtlSeconds,
        int maxActiveSessions,
        int maxFilesPerBatch,
        long maxFileSizeBytes,
        long maxBatchSizeBytes,
        int maxConcurrentTurboStreams,
        int maxHttpSignalClients,
        int maxWsMessageBytes,
        boolean allowPrivateLanOrigins,
        boolean trustProxyHeaders,
        String corsAllowedOrigins,
        int frontendPort,
        String stunUrls,
        String turnUrls,
        String turnSharedSecret,
        long turnTtlSeconds,
        String adminApiKey,
        String turnUsername,
        String turnCredential
) {
    public AppProperties {
        if (maxBatchSizeBytes <= 0) maxBatchSizeBytes = Math.max(maxFileSizeBytes, 5L * 1024 * 1024 * 1024);
        if (maxConcurrentTurboStreams <= 0) maxConcurrentTurboStreams = 16;
        if (maxHttpSignalClients <= 0) maxHttpSignalClients = 500;
    }

    public boolean hasStaticTurnCredentials() {
        return turnUsername != null && !turnUsername.isBlank()
                && turnCredential != null && !turnCredential.isBlank();
    }

    public List<String> parsedAllowedOrigins() {
        return splitCsv(corsAllowedOrigins);
    }

    public List<String> parsedStunUrls() {
        return splitCsv(stunUrls);
    }

    public List<String> parsedTurnUrls() {
        return splitCsv(turnUrls);
    }

    private static List<String> splitCsv(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        return Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toList();
    }
}
