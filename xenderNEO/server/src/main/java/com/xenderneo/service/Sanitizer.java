package com.xenderneo.service;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

public final class Sanitizer {
    public static final String CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    public static final int CODE_LENGTH = 6;
    public static final Pattern CODE_PATTERN = Pattern.compile("^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$");
    public static final Pattern SHA256_PATTERN = Pattern.compile("^[a-fA-F0-9]{64}$");
    public static final Set<String> VALID_DEVICE_TYPES = Set.of("desktop", "mobile", "tablet", "browser");
    public static final Set<String> VALID_SEVERITIES = Set.of("info", "success", "warning", "error");
    public static final Set<String> VALID_STATUSES = Set.of(
            "created", "connecting", "waiting_for_approval", "queued",
            "transferring", "paused", "interrupted", "resuming", "verifying",
            "completed", "failed", "cancelled"
    );
    private static final SecureRandom RANDOM = new SecureRandom();

    private Sanitizer() {}

    public static String generatePairingCode(Set<String> existingCodes) {
        for (int attempt = 0; attempt < 30; attempt++) {
            StringBuilder sb = new StringBuilder(CODE_LENGTH);
            for (int i = 0; i < CODE_LENGTH; i++) {
                sb.append(CODE_ALPHABET.charAt(RANDOM.nextInt(CODE_ALPHABET.length())));
            }
            String code = sb.toString();
            if (!existingCodes.contains(code)) return code;
        }
        throw new IllegalStateException("Unable to allocate unique pairing code");
    }

    public static String text(String raw, int maxLen, String fallback) {
        if (raw == null) return fallback;
        String cleaned = raw.replaceAll("[\\u0000-\\u001f\\u007f<>]", "").trim();
        if (cleaned.isEmpty()) return fallback;
        return cleaned.length() > maxLen ? cleaned.substring(0, maxLen) : cleaned;
    }

    public static String filename(String rawName) {
        if (rawName == null || rawName.isBlank()) return "unnamed-file";
        String[] segments = rawName.split("[\\\\/]");
        String base = segments.length > 0 ? segments[segments.length - 1] : "unnamed-file";
        String cleaned = base
                .replaceAll("[\\u0000-\\u001f\\u007f<>:\"|?*]", "_")
                .replaceAll("^\\.+", "_")
                .trim();
        if (cleaned.isEmpty()) return "unnamed-file";
        return cleaned.length() > 200 ? cleaned.substring(0, 200) : cleaned;
    }

    public static String relativePath(String rawPath, String fallbackName) {
        if (rawPath == null || rawPath.isBlank()) return fallbackName;
        String[] parts = rawPath.replace('\\', '/').split("/");
        List<String> safe = new ArrayList<>();
        for (String p : parts) {
            String cleaned = p.replaceAll("[\\u0000-\\u001f\\u007f<>:\"|?*]", "_").trim();
            if (!cleaned.isEmpty() && !".".equals(cleaned) && !"..".equals(cleaned)) safe.add(cleaned);
        }
        if (safe.isEmpty()) return fallbackName;
        String joined = String.join("/", safe);
        return joined.length() > 300 ? joined.substring(0, 300) : joined;
    }

    public static final Pattern MIME_PATTERN = Pattern.compile("^[a-zA-Z0-9.+_-]{1,60}/[a-zA-Z0-9.+_-]{1,60}$");

    public static String mimeType(String raw) {
        if (raw == null || raw.isBlank() || raw.length() > 120) return "application/octet-stream";
        String cleaned = raw.replaceAll("[\\u0000-\\u001f\\u007f]", "").trim().toLowerCase();
        int semi = cleaned.indexOf(';');
        String base = semi > 0 ? cleaned.substring(0, semi).trim() : cleaned;
        return MIME_PATTERN.matcher(base).matches() ? base : "application/octet-stream";
    }

    public static String sha256(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        return SHA256_PATTERN.matcher(trimmed).matches() ? trimmed.toLowerCase() : "";
    }

    public static String deviceType(String raw) {
        if (raw == null) return "browser";
        String lower = raw.trim().toLowerCase();
        return VALID_DEVICE_TYPES.contains(lower) ? lower : "browser";
    }

    public static String severity(String raw) {
        if (raw == null) return "info";
        String lower = raw.trim().toLowerCase();
        return VALID_SEVERITIES.contains(lower) ? lower : "info";
    }

    public static String transferStatus(String raw) {
        if (raw == null) return "completed";
        String lower = raw.trim().toLowerCase();
        return VALID_STATUSES.contains(lower) ? lower : "completed";
    }
}
