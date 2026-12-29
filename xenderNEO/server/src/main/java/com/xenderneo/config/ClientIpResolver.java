package com.xenderneo.config;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Component;

/**
 * Safely resolves client IP address without blindly trusting arbitrary X-Forwarded-For headers.
 * Honors forwarded headers ONLY when xenderneo.trust-proxy-headers is explicitly enabled
 * (e.g., behind Caddy/nginx in production).
 */
@Component
public class ClientIpResolver {
    private final AppProperties props;

    public ClientIpResolver(AppProperties props) {
        this.props = props;
    }

    public String resolve(HttpServletRequest request) {
        if (request == null) return "unknown";
        if (props.trustProxyHeaders()) {
            String xff = request.getHeader("X-Forwarded-For");
            if (xff != null && !xff.isBlank()) {
                // Take rightmost hop added by the trusted reverse proxy to prevent client spoofing
                String[] parts = xff.split(",");
                String candidate = parts[parts.length - 1].trim();
                if (!candidate.isEmpty() && candidate.length() <= 64) {
                    return candidate;
                }
            }
            String realIp = request.getHeader("X-Real-IP");
            if (realIp != null && !realIp.isBlank() && realIp.trim().length() <= 64) {
                return realIp.trim();
            }
        }
        String remote = request.getRemoteAddr();
        return (remote != null && !remote.isBlank()) ? remote : "unknown";
    }
}
