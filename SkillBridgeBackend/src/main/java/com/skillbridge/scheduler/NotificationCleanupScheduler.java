package com.skillbridge.scheduler;

import com.skillbridge.repository.NotificationRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;

/**
 * Hard-deletes read notifications older than 30 days for every user type
 * (student, other_user, business, admin). Unread notifications are kept —
 * the user hasn't seen them yet, so it's never safe to drop them silently.
 *
 * <p>The {@code read_at} timestamp is set by
 * {@code NotificationServiceImpl.markAsRead} and by the native
 * {@code markAllAsRead} query in {@code NotificationRepository}. Legacy rows
 * predating the {@code read_at} column have {@code read_at = NULL}; the
 * underlying query falls back to {@code created_at} in that case so legacy
 * data also gets cleaned up instead of living forever.
 *
 * <p>The sweep runs once a minute after startup AND every hour after that.
 * The startup run matters in practice — if the backend is restarted often
 * during development a pure cron schedule could go a long time between
 * actual sweeps. The user reported "24h passed and rows are still there",
 * which is exactly the symptom you'd see from a backend that boots, never
 * crosses a top-of-the-hour tick, and exits.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class NotificationCleanupScheduler {

    private final NotificationRepository notificationRepository;

    private static final long READ_NOTIFICATION_TTL_DAYS = 30L;

    /**
     * One minute after startup, then hourly thereafter. fixedDelay measures
     * from the END of the previous run, so a long sweep won't pile up.
     */
    @Scheduled(initialDelay = 60_000L, fixedDelay = 60L * 60L * 1000L)
    public void deleteExpiredReadNotifications() {
        OffsetDateTime cutoff = OffsetDateTime.now().minusDays(READ_NOTIFICATION_TTL_DAYS);
        int deleted;
        try {
            deleted = notificationRepository.deleteReadNotificationsOlderThan(cutoff);
        } catch (Exception e) {
            log.warn("Notification cleanup sweep failed: {}", e.getMessage());
            return;
        }
        if (deleted > 0) {
            log.info("Deleted {} read notifications older than {} ({} days)",
                deleted, cutoff, READ_NOTIFICATION_TTL_DAYS);
        }
    }
}
