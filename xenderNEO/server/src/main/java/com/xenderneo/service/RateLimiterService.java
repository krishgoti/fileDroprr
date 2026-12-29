package com.xenderneo.service;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Bounded in-memory fixed-window rate limiter with scheduled expired-bucket eviction
 * to prevent unbounded heap growth under high traffic or abusive IP rotation.
 * Note: For multi-replica horizontal scaling, replace with a distributed limiter (e.g. Redis).
 */
@Service
public class RateLimiterService {
    private static final int MAX_BUCKETS = 20_000;

    private static final class Bucket {
        long windowStart;
        long windowMs;
        int count;

        Bucket(long windowStart, long windowMs) {
            this.windowStart = windowStart;
            this.windowMs = windowMs;
        }

        boolean isExpired(long now) {
            return now - windowStart > windowMs;
        }
    }

    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();
    private final AtomicInteger bucketCount = new AtomicInteger(0);

    public boolean allow(String subjectId, String action, int maxRequests, long windowMs) {
        if (subjectId == null || subjectId.isBlank() || maxRequests <= 0 || windowMs <= 0) return false;
        String key = subjectId + ":" + action;
        long now = System.currentTimeMillis();

        // Guard against unbounded map growth between scheduled sweeps
        if (bucketCount.get() >= MAX_BUCKETS && !buckets.containsKey(key)) {
            evictExpired(now);
            if (bucketCount.get() >= MAX_BUCKETS) {
                return false;
            }
        }

        Bucket bucket = buckets.compute(key, (k, existing) -> {
            if (existing == null) {
                bucketCount.incrementAndGet();
                return new Bucket(now, windowMs);
            }
            if (existing.isExpired(now)) {
                existing.windowStart = now;
                existing.windowMs = windowMs;
                existing.count = 0;
            }
            return existing;
        });
        synchronized (bucket) {
            if (bucket.isExpired(now)) {
                bucket.windowStart = now;
                bucket.windowMs = windowMs;
                bucket.count = 0;
            }
            bucket.count += 1;
            return bucket.count <= maxRequests;
        }
    }

    public void clearSubject(String subjectId) {
        if (subjectId == null || subjectId.isBlank()) return;
        String prefix = subjectId + ":";
        buckets.entrySet().removeIf(entry -> {
            if (entry.getKey().startsWith(prefix)) {
                bucketCount.decrementAndGet();
                return true;
            }
            return false;
        });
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
            boolean expired;
            synchronized (b) {
                expired = b.isExpired(now);
            }
            if (expired && buckets.remove(entry.getKey(), b)) {
                bucketCount.decrementAndGet();
                removed += 1;
            }
        }
        return removed;
    }

    public int activeBucketCount() {
        return Math.max(0, bucketCount.get());
    }
}
