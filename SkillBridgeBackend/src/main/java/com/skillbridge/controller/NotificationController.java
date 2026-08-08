package com.skillbridge.controller;

import com.skillbridge.component.UserTypeResolver;
import com.skillbridge.dto.request.UpdateNotificationPreferenceRequest;
import com.skillbridge.dto.response.NotificationResponse;
import com.skillbridge.service.NotificationService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Endpoints:
 *   GET  /api/notifications               → getMyNotifications (200)
 *                                           Query: unreadOnly=true (optional)
 *   PUT  /api/notifications/{id}/read     → markAsRead (200)
 *   PUT  /api/notifications/read-all      → markAllAsRead (204)
 *   GET  /api/notifications/unread-count  → getUnreadCount (200)
 *                                           Returns: { "count": 5 }
 *
 * (FCM push endpoints were removed — see commit message; in-app
 * notifications still work fine without them.)
 */

/**
 * REST controller for notifications.
 * All endpoints require a valid JWT.
 */

@RestController
@RequiredArgsConstructor
public class NotificationController {

    private final NotificationService notificationService;
    private final UserTypeResolver userTypeResolver;

    /** GET /api/notifications?unreadOnly=false — get all (or unread only) notifications */
    @GetMapping("/api/notifications")
    public ResponseEntity<List<NotificationResponse>> getMyNotifications(
            @RequestParam(defaultValue = "false") boolean unreadOnly,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(notificationService.getMyNotifications(userId, userTypeResolver.resolveUserType(userId), unreadOnly));
    }

    /** PUT /api/notifications/{id}/read — mark one notification as read */
    @PutMapping("/api/notifications/{id}/read")
    public ResponseEntity<Void> markAsRead(@PathVariable UUID id, Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        notificationService.markAsRead(id, userId);
        return ResponseEntity.ok().build();
    }

    /** PATCH /api/notifications/{id}/read — same as PUT (frontend uses PATCH) */
    @PatchMapping("/api/notifications/{id}/read")
    public ResponseEntity<Void> markAsReadPatch(@PathVariable UUID id, Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        notificationService.markAsRead(id, userId);
        return ResponseEntity.ok().build();
    }

    /**
     * PUT /api/notifications/{id}/toggle-read — flip is_read for one row.
     * Tapping an unread notification marks it read, tapping a read one
     * marks it unread again. Returns {@code { "isRead": true|false }} so
     * the frontend can patch its local state without a refetch.
     */
    @PutMapping("/api/notifications/{id}/toggle-read")
    public ResponseEntity<Map<String, Boolean>> toggleRead(
            @PathVariable UUID id, Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        boolean nowRead = notificationService.toggleRead(id, userId);
        return ResponseEntity.ok(Map.of("isRead", nowRead));
    }

    /** PATCH variant — same handler, lets the frontend use PATCH if it prefers. */
    @PatchMapping("/api/notifications/{id}/toggle-read")
    public ResponseEntity<Map<String, Boolean>> toggleReadPatch(
            @PathVariable UUID id, Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        boolean nowRead = notificationService.toggleRead(id, userId);
        return ResponseEntity.ok(Map.of("isRead", nowRead));
    }

    /** PUT /api/notifications/read-all — mark all as read */
    @PutMapping("/api/notifications/read-all")
    public ResponseEntity<Void> markAllAsRead(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        notificationService.markAllAsRead(userId, userTypeResolver.resolveUserType(userId));
        return ResponseEntity.noContent().build();
    }

    /** PATCH /api/notifications/read-all — same as PUT (frontend uses PATCH) */
    @PatchMapping("/api/notifications/read-all")
    public ResponseEntity<Void> markAllAsReadPatch(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        notificationService.markAllAsRead(userId, userTypeResolver.resolveUserType(userId));
        return ResponseEntity.noContent().build();
    }

    /**
     * DELETE /api/notifications/read — wipes every notification the caller
     * has already marked as read. Used by the "Clear read" button on every
     * notifications page so users can clean up after themselves without
     * piling up history.
     *
     * Unread notifications are left alone — only seen ones are removed.
     */
    @DeleteMapping("/api/notifications/read")
    public ResponseEntity<Void> deleteReadNotifications(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        notificationService.deleteReadNotifications(
            userId, userTypeResolver.resolveUserType(userId));
        return ResponseEntity.noContent().build();
    }

    /**
     * DELETE /api/notifications/unread — wipes every UNREAD notification
     * the caller has. Backs the "Delete all unread" button at the top of
     * each role's notifications page. Read history is preserved.
     */
    @DeleteMapping("/api/notifications/unread")
    public ResponseEntity<Void> deleteUnreadNotifications(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        notificationService.deleteUnreadNotifications(
            userId, userTypeResolver.resolveUserType(userId));
        return ResponseEntity.noContent().build();
    }

    /**
     * DELETE /api/notifications/{id} — delete a single notification by id.
     * Only the owner can delete their own row; the service enforces this.
     */
    @DeleteMapping("/api/notifications/{id}")
    public ResponseEntity<Void> deleteNotification(
            @PathVariable("id") UUID id,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        notificationService.deleteNotification(id, userId);
        return ResponseEntity.noContent().build();
    }

    /**
     * DELETE /api/notifications — delete EVERY notification the caller has,
     * read or not. Backs the top-of-page "Delete all" button. Use with
     * care — there's no undo.
     */
    @DeleteMapping("/api/notifications")
    public ResponseEntity<Void> deleteAllNotifications(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        notificationService.deleteAllNotifications(
            userId, userTypeResolver.resolveUserType(userId));
        return ResponseEntity.noContent().build();
    }

    /** GET /api/notifications/unread-count — returns { "count": 5 } */
    @GetMapping("/api/notifications/unread-count")
    public ResponseEntity<Map<String, Long>> getUnreadCount(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(Map.of("count", notificationService.getUnreadCount(userId, userTypeResolver.resolveUserType(userId))));
    }

    /** GET /api/notifications/preferences — get all notification preferences */
    @GetMapping("/api/notifications/preferences")
    public ResponseEntity<List<Map<String, Object>>> getPreferences(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(notificationService.getNotificationPreferences(userId, userTypeResolver.resolveUserType(userId)));
    }

    /** PUT /api/notifications/preferences — toggle in-app or push for a notification type */
    @PutMapping("/api/notifications/preferences")
    public ResponseEntity<Void> updatePreference(
            @Valid @RequestBody UpdateNotificationPreferenceRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        notificationService.updateNotificationPreference(userId, userTypeResolver.resolveUserType(userId), request);
        return ResponseEntity.ok().build();
    }

    // FCM endpoints removed — push notifications were dropped from the
    // build to make local setup easier (no Firebase service account
    // file required to boot the app). In-app notifications still work
    // through the unchanged NotificationService.
}
