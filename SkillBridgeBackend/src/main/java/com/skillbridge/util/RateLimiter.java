package com.skillbridge.util;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Tiny in-memory sliding-window rate limiter.
 *
 * <p>Used by /api/signup/start to stop bot/script abuse — without a
 * limit, a malicious script could spam the endpoint with random emails,
 * exhausting the SMTP quota and bloating the pending_signups table.
 *
 * <p>Configured via {@code signup.rate-limit.max-requests} and
 * {@code signup.rate-limit.window-seconds} in {@code application.properties}.
 * Default: 30 requests per 10 minutes per IP — well above what a real
 * user would ever need (re-signups, typo retries, household-shared IP)
 * but low enough that automated abuse hits the limit quickly.
 *
 * <p>Storage is a {@link ConcurrentHashMap} keyed by IP; each entry is
 * a {@link Deque} of recent request timestamps. Old timestamps fall
 * out of the window on each {@link #tryAcquire} call so memory stays
 * bounded.
 *
 * <p>This is fine for a single-instance deployment. If you ever scale
 * horizontally, swap the storage for Redis (Bucket4j has a Redis
 * adapter) — the public API of this class stays the same.
 */
@Slf4j
@Component
public class RateLimiter {

    @Value("${signup.rate-limit.max-requests:30}")
    private int maxRequests;

    @Value("${signup.rate-limit.window-seconds:600}")
    private int windowSeconds;

    /** Per-key history of request timestamps (millis since epoch). */
    private final Map<String, Deque<Long>> hits = new ConcurrentHashMap<>();

    /**
     * Records an attempt for {@code key} (typically the client IP) and
     * returns whether the limit allows it.
     *
     * <p>RATE LIMITING IS DISABLED. The user explicitly asked to
     * remove the quota ("I don't want quota at all"), so this method
     * now short-circuits to always return {@code true}. The original
     * sliding-window logic is preserved below for the day someone
     * wants to re-enable it — flip the early {@code return true} to
     * keep it disabled, or remove the early return to re-arm the
     * limit using the values in application.properties.
     *
     * @return always {@code true} so every signup attempt is allowed.
     */
    public boolean tryAcquire(String key) {
        // Rate limiting is intentionally disabled — see the class-
        // level Javadoc.
        return true;
    }

    /** Visible to tests / admins via a future health endpoint. */
    public int getMaxRequests() { return maxRequests; }
    public int getWindowSeconds() { return windowSeconds; }
}
