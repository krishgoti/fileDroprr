package com.xenderneo.service;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Bounded in-memory fixed-window rate limiter with atomic bucket updates
 * and scheduled expired-bucket eviction to prevent heap growth under IP rotation.
 * Note: For multi-replica horizontal scaling, replace with a distributed limiter (e.g. Redis).
 */
@Service
public class RateLimiterService {
    private static final int MAX_BUCKETS = 20_000;

    private static final class Bucket {
        final long windowStart;
        final long windowMs;
        int count;

        Bucket(long windowStart, long windowMs, int count) {
            this.windowStart = windowStart;
            this.windowMs = windowMs;
            this.count = count;
        }

        boolean isExpired(long now) {
            return now - windowStart > windowMs;
        }
    }

    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();

    public boolean allow(String subjectId, String action, int maxRequests, long windowMs) {
        if (subjectId == null || subjectId.isBlank() || maxRequests <= 0 || windowMs <= 0) return false;
        String key = subjectId + ":" + action;
        long now = System.currentTimeMillis();

        // Guard against unbounded map growth between scheduled sweeps
        if (buckets.mappingCount() >= MAX_BUCKETS && !buckets.containsKey(key)) {
            evictExpired(now);
            if (buckets.mappingCount() >= MAX_BUCKETS) {
                return false;
            }
        }

        AtomicBoolean allowed = new AtomicBoolean(false);
        buckets.compute(key, (k, existing) -> {
            if (existing == null || existing.isExpired(now)) {
                allowed.set(true);
                return new Bucket(now, windowMs, 1);
            }
            existing.count += 1;
            allowed.set(existing.count <= maxRequests);
            return existing;
        });
        return allowed.get();
    }

    public void clearSubject(String subjectId) {
        if (subjectId == null || subjectId.isBlank()) return;
        String prefix = subjectId + ":";
        buckets.keySet().removeIf(k -> k.startsWith(prefix));
    }

    @Scheduled(fixedDelay = 60_000)
    public void evictExpiredScheduled() {
        evictExpired(System.currentTimeMillis());
    }

    public int evictExpired(long now) {
        int removed = 0;
        var it = buckets.entrySet().iterator();
        while (it.hasNext()) {
            var entry = it.next();
            Bucket b = entry.getValue();
            if (b != null && b.isExpired(now) && buckets.remove(entry.getKey(), b)) {
                removed += 1;
            }
        }
        return removed;
    }

    public int activeBucketCount() {
        return (int) Math.min(Integer.MAX_VALUE, buckets.mappingCount());
    }
}
