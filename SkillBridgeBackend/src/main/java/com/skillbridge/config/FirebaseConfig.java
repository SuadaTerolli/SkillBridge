package com.skillbridge.config;

/**
 * Firebase / FCM has been removed from this build.
 *
 * <p>Push notifications via Firebase Cloud Messaging caused a
 * "service account file missing" boot failure on dev machines that
 * didn't have the JSON key set up. The whole subsystem was retired
 * — in-app notifications still work fine through the unchanged
 * {@code NotificationService}; the frontend polls
 * {@code /api/notifications/unread-count} every 60 s for the bell-icon
 * badge.
 *
 * <p>This class is intentionally empty — it remains only so Spring
 * doesn't scan an orphan reference. Safe to delete the file once
 * you're comfortable purging the directory entirely.
 */
public final class FirebaseConfig {
    private FirebaseConfig() {}
}
