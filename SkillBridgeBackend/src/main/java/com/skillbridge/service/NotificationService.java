package com.skillbridge.service;

import com.skillbridge.dto.response.NotificationResponse;
import com.skillbridge.dto.request.UpdateNotificationPreferenceRequest;

import java.util.List;
import java.util.UUID;

/**
 * Service for creating and delivering notifications.
 *
 * This is the CENTRAL service called by all other services when something noteworthy happens.
 * It handles: in-app notification creation + Android FCM push delivery.
 *
 * sendNotification(UUID recipientUserId, String recipientUserType, String type, String title, String message,
 *                   String referenceType, UUID referenceId):
 *   1. Check notification_preferences for this user + type:
 *      - If preference row exists and inAppEnabled = false → skip insert
 *      - If no preference row exists → send (default is enabled)
 *   2. INSERT into notifications table
 *   3. Check preferences for pushEnabled:
 *      - If pushEnabled = false → skip FCM
 *      - Query fcm_tokens WHERE user_id = recipientUserId AND device_type = 'android' AND is_active = true
 *      - If tokens found: send FCM push to each token via Firebase Admin SDK
 *      - If FCM returns "UNREGISTERED" error → set that token's is_active = false
 *   → Catch all exceptions silently — notification failure should NEVER break the main flow
 *
 * sendToAllAdminsWithPermission(String permission, String type, String title, String message):
 *   - Query AdminRepository for all active admins with the given permission
 *   - Call sendNotification() for each
 *   - Used for: new_student_signup, new_report, new_skill_submission
 *
 * getMyNotifications(UUID userId, String userType, boolean unreadOnly):
 *   - Return List<NotificationResponse> ordered by createdAt DESC
 *
 * markAsRead(UUID notificationId, UUID userId):
 *   - Fetch notification → 404 if not found
 *   - Verify notification.userId = userId → 403
 *   - Set isRead = true
 *
 * markAllAsRead(UUID userId, String userType):
 *   - Update all unread notifications for this user to isRead = true
 *
 * getUnreadCount(UUID userId, String userType):
 *   - Return long count of unread notifications
 *
 * createDefaultPreferences(UUID userId, String userType):
 *   - Called by PaymentService after payment (for other_users and businesses)
 *   - Called by AdminService after student approval
 *   - Inserts default NotificationPreference rows for all notification types
 *   - Locked types: 'account_approved', 'account_rejected', 'payment_success', 'payment_failed'
 */

public interface NotificationService {
    void sendNotification(UUID recipientUserId, String recipientUserType, String type,
                          String title, String message, String referenceType, UUID referenceId);
    void sendToAllAdminsWithPermission(String permission, String type, String title, String message);
    List<NotificationResponse> getMyNotifications(UUID userId, String userType, boolean unreadOnly);
    void markAsRead(UUID notificationId, UUID userId);
    void markAllAsRead(UUID userId, String userType);
    /**
     * Flip a single notification between read and unread. Used by the
     * tap-to-toggle UX on every notifications page — tapping an unread
     * row marks it read, tapping a read row marks it unread again.
     * Returns the new isRead value so the frontend can patch its local
     * copy without a refetch.
     */
    boolean toggleRead(UUID notificationId, UUID userId);
    /**
     * Hard-delete every UNREAD notification belonging to this user. Drives
     * the "Delete all unread" button on each role's notifications page.
     * Read rows are kept (they're handled by the scheduler and the
     * existing "Clear read" / "Delete all" buttons).
     */
    void deleteUnreadNotifications(UUID userId, String userType);
    /**
     * Hard-delete every notification this user has already marked as read.
     * Unread rows are preserved. Backs the "Clear read" button on each
     * role's notifications page.
     */
    void deleteReadNotifications(UUID userId, String userType);
    /** Delete a single notification by id. Only the owner can delete it
     *  — the impl throws ForbiddenException if the row's userId doesn't
     *  match the caller's. */
    void deleteNotification(UUID notificationId, UUID userId);
    /** Delete EVERY notification belonging to this user (read or not). */
    void deleteAllNotifications(UUID userId, String userType);
    long getUnreadCount(UUID userId, String userType);
    void createDefaultPreferences(UUID userId, String userType);
    void updateNotificationPreference(UUID userId, String userType, UpdateNotificationPreferenceRequest request);
    List<java.util.Map<String, Object>> getNotificationPreferences(UUID userId, String userType);
}
