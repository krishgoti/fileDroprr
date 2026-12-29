package com.xenderneo.config;

import org.springframework.stereotype.Component;

import java.net.URI;
import java.util.regex.Pattern;

@Component
public class OriginPolicy {
    private static final Pattern IP_10 = Pattern.compile("^10\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}$");
    private static final Pattern IP_192 = Pattern.compile("^192\\.168\\.\\d{1,3}\\.\\d{1,3}$");
    private static final Pattern IP_172 = Pattern.compile("^172\\.(\\d{1,3})\\.\\d{1,3}\\.\\d{1,3}$");

    private final AppProperties props;

    public OriginPolicy(AppProperties props) {
        this.props = props;
    }

    public boolean isAllowed(String origin) {
        if (origin == null || origin.isBlank()) return true;
        if (props.parsedAllowedOrigins().contains(origin)) return true;
        return props.allowPrivateLanOrigins() && isPrivateLanOrigin(origin);
    }

    private boolean isPrivateLanOrigin(String origin) {
        try {
            URI uri = URI.create(origin);
            String scheme = uri.getScheme();
            if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) return false;
            String host = uri.getHost();
            if (host == null) return false;
            if ("localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "::1".equals(host) || "[::1]".equals(host)) {
                return true;
            }
            if (IP_10.matcher(host).matches() || IP_192.matcher(host).matches()) return true;
            var m = IP_172.matcher(host);
            if (m.matches()) {
                int second = Integer.parseInt(m.group(1));
                return second >= 16 && second <= 31;
            }
            return false;
        } catch (Exception ignored) {
            return false;
        }
    }
}
