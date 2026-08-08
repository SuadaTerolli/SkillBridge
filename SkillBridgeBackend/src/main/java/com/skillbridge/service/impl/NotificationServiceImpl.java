package com.skillbridge.service.impl;

import org.springframework.stereotype.Service;
import com.skillbridge.service.NotificationService;
import com.skillbridge.repository.NotificationRepository;
import com.skillbridge.repository.NotificationPreferenceRepository;
import com.skillbridge.repository.AdminRepository;
import com.skillbridge.dto.response.NotificationResponse;
import com.skillbridge.dto.request.UpdateNotificationPreferenceRequest;
import com.skillbridge.model.Notification;
import com.skillbridge.model.NotificationPreference;
import com.skillbridge.model.Admin;
import com.skillbridge.model.NotificationType;
import com.skillbridge.model.ReferenceType;
import com.skillbridge.model.UserType;
import com.skillbridge.exception.NotFoundException;
import com.skillbridge.exception.ForbiddenException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.util.List;
import java.util.UUID;
import java.util.Optional;

@Service
public class NotificationServiceImpl implements NotificationService {
    private final NotificationRepository notificationRepository;
    private final NotificationPreferenceRepository preferenceRepository;
    private final AdminRepository adminRepository;

    private static final Logger logger = LoggerFactory.getLogger(NotificationServiceImpl.class);

    public NotificationServiceImpl(
            NotificationRepository notificationRepository,
            NotificationPreferenceRepository preferenceRepository,
            AdminRepository adminRepository) {
        this.notificationRepository = notificationRepository;
        this.preferenceRepository = preferenceRepository;
        this.adminRepository = adminRepository;
    }

    @Override
    public void sendNotification(UUID recipientUserId, String recipientUserType, String type, String title, String message, String referenceType, UUID referenceId) {
        try {
            String typeUpper = type.toUpperCase();
            String userTypeUpper = recipientUserType.toUpperCase();

            // Check in-app preference (DB stores enum names in uppercase).
            // The user_type column is an @Enumerated(STRING) UserType so it is
            // stored as e.g. "STUDENT", "BUSINESS". Callers pass lowercase from
            // UserTypeResolver, so we MUST uppercase before any native-query
            // comparison or the row will silently never be found.
            Optional<NotificationPreference> pref = preferenceRepository
                .findByUserIdAndUserTypeAndNotificationType(recipientUserId, userTypeUpper, typeUpper);
            if (pref.isPresent() && Boolean.FALSE.equals(pref.get().getInAppEnabled())) {
                return; // in-app disabled for this type
            }

            // Resolve ReferenceType safely. The DB has a CHECK constraint
            // (notifications_reference_type_check) that only accepts the
            // canonical reference types — JOB / APPLICATION / REQUEST /
            // REVIEW / REPORT / SUBSCRIPTION / STUDENT_ACCOUNT. Folding the
            // service-layer aliases (JOB_APPLICATION → APPLICATION,
            // JOB_REQUEST → REQUEST) here keeps the insert from blowing up
            // with "new row for relation notifications violates check
            // constraint notifications_reference_type_check".
            ReferenceType refType = null;
            if (referenceType != null) {
                String key = referenceType.toUpperCase();
                if ("JOB_REQUEST".equals(key)) key = "REQUEST";
                else if ("JOB_APPLICATION".equals(key)) key = "APPLICATION";
                try { refType = ReferenceType.valueOf(key); }
                catch (IllegalArgumentException ignored) {}
            }

            // Insert in-app notification. Push delivery (FCM) was
            // removed from this build — see commit message; only the
            // database row is created from here. The frontend's
            // existing 60-s poll surfaces every new row in the bell
            // icon + notifications page without needing FCM.
            Notification notification = Notification.builder()
                .userId(recipientUserId)
                .userType(UserType.valueOf(userTypeUpper))
                .type(NotificationType.valueOf(typeUpper))
                .title(title)
                .message(message)
                .referenceType(refType)
                .referenceId(referenceId)
                .isRead(false)
                .build();
            notificationRepository.save(notification);
        } catch (Exception e) {
            logger.error("Failed to send notification to {} {}: {}", recipientUserType, recipientUserId, e.getMessage());
            // Never throw — notification failures must not break the main flow
        }
    }

    @Override
    public void sendToAllAdminsWithPermission(String permission, String type, String title, String message) {
        // Convert the String the caller hands us (e.g. "MANAGE_REPORTS")
        // into the AdminPermission enum the JPQL query now requires.
        // Unknown permission names return no admins (logged) instead of
        // crashing the whole notification dispatch.
        com.skillbridge.model.AdminPermission permissionEnum;
        try {
            permissionEnum = com.skillbridge.model.AdminPermission.valueOf(permission);
        } catch (IllegalArgumentException e) {
            logger.warn("sendToAllAdminsWithPermission: unknown permission '{}'", permission);
            return;
        }
        List<Admin> admins = adminRepository.findAllByPermissionsContaining(permissionEnum);
        for (Admin admin : admins) {
            sendNotification(admin.getId(), "admin", type, title, message, null, null);
        }
    }

    @Override
    public List<NotificationResponse> getMyNotifications(UUID userId, String userType, boolean unreadOnly) {
        // user_type is an @Enumerated(STRING) UserType column → stored uppercase.
        // Callers pass lowercase from UserTypeResolver; uppercase before binding.
        String userTypeUpper = userType == null ? null : userType.toUpperCase();
        List<Notification> notifications;
        if (unreadOnly) {
            notifications = notificationRepository.findAllByUserIdAndUserTypeAndIsReadFalseOrderByCreatedAtDesc(userId, userTypeUpper);
        } else {
            notifications = notificationRepository.findAllByUserIdAndUserTypeOrderByCreatedAtDesc(userId, userTypeUpper);
        }
        return notifications.stream().map(NotificationResponse::fromEntity).toList();
    }

    @Override
    public void markAsRead(UUID notificationId, UUID userId) {
        Notification notification = notificationRepository.findById(notificationId).orElseThrow(() -> new NotFoundException("Notification not found"));
        if (!notification.getUserId().equals(userId)) {
            throw new ForbiddenException("Access denied");
        }
        // Only stamp readAt the FIRST time the row is read. Re-tapping an
        // already-read row would otherwise reset the 24h auto-delete timer
        // and keep the notification alive forever.
        if (!Boolean.TRUE.equals(notification.getIsRead())) {
            notification.setIsRead(true);
            notification.setReadAt(java.time.OffsetDateTime.now());
            notificationRepository.save(notification);
        }
    }

    @Override
    public void markAllAsRead(UUID userId, String userType) {
        String userTypeUpper = userType == null ? null : userType.toUpperCase();
        notificationRepository.markAllAsRead(userId, userTypeUpper);
    }

    @Override
    public boolean toggleRead(UUID notificationId, UUID userId) {
        Notification n = notificationRepository.findById(notificationId)
            .orElseThrow(() -> new NotFoundException("Notification not found"));
        if (!n.getUserId().equals(userId)) {
            throw new ForbiddenException("Access denied");
        }
        // Flip the read state in place. When going unread → read we stamp
        // readAt so the cleanup scheduler can later sweep it. Going the
        // other way (read → unread) we clear readAt so the row doesn't
        // get auto-deleted prematurely.
        boolean wasRead = Boolean.TRUE.equals(n.getIsRead());
        if (wasRead) {
            n.setIsRead(false);
            n.setReadAt(null);
        } else {
            n.setIsRead(true);
            n.setReadAt(java.time.OffsetDateTime.now());
        }
        notificationRepository.save(n);
        return !wasRead;
    }

    @Override
    @org.springframework.transaction.annotation.Transactional
    public void deleteUnreadNotifications(UUID userId, String userType) {
        String userTypeUpper = userType == null ? null : userType.toUpperCase();
        notificationRepository.deleteAllByUserIdAndUserTypeAndIsReadFalse(
            userId, userTypeUpper);
    }

    @Override
    @org.springframework.transaction.annotation.Transactional
    public void deleteReadNotifications(UUID userId, String userType) {
        // Delete every row this user has already marked as read. Unread
        // rows are left in place. Spring Data's derived-delete generates
        // the right WHERE clause; the @Transactional is required because
        // bulk-deletes need an active transaction.
        String userTypeUpper = userType == null ? null : userType.toUpperCase();
        notificationRepository.deleteAllByUserIdAndUserTypeAndIsReadTrue(
            userId, userTypeUpper);
    }

    @Override
    @org.springframework.transaction.annotation.Transactional
    public void deleteNotification(UUID notificationId, UUID userId) {
        Notification n = notificationRepository.findById(notificationId)
            .orElse(null);
        if (n == null) return; // already gone — treat as success
        if (!java.util.Objects.equals(n.getUserId(), userId)) {
            throw new com.skillbridge.exception.ForbiddenException(
                "You can't delete someone else's notification");
        }
        notificationRepository.delete(n);
    }

    @Override
    @org.springframework.transaction.annotation.Transactional
    public void deleteAllNotifications(UUID userId, String userType) {
        String userTypeUpper = userType == null ? null : userType.toUpperCase();
        notificationRepository.deleteAllByUserIdAndUserType(userId, userTypeUpper);
    }

    @Override
    public long getUnreadCount(UUID userId, String userType) {
        String userTypeUpper = userType == null ? null : userType.toUpperCase();
        return notificationRepository.countByUserIdAndUserTypeAndIsReadFalse(userId, userTypeUpper);
    }

    @Override
    public void createDefaultPreferences(UUID userId, String userType) {
        // Idempotent: skip any (userType, notificationType) that already
        // has a row for this user. Without this, a retry of the signup
        // flow would hit the unique constraint on
        // (user_id, notification_type) and throw — which previously
        // poisoned the surrounding transaction with rollback-only.
        String userTypeUpper = userType.toUpperCase();
        for (NotificationType type : NotificationType.values()) {
            try {
                if (preferenceRepository
                        .findByUserIdAndUserTypeAndNotificationType(userId, userTypeUpper, type.name())
                        .isPresent()) {
                    continue;
                }
                NotificationPreference pref = NotificationPreference.builder()
                    .userId(userId)
                    .userType(UserType.valueOf(userTypeUpper))
                    .notificationType(type)
                    .inAppEnabled(true)
                    .pushEnabled(true)
                    .build();
                preferenceRepository.save(pref);
            } catch (Exception e) {
                // Constraint race / unrelated DB hiccup — log and keep going.
                // We never want a notification preference to fail an account
                // creation.
                logger.warn("createDefaultPreferences: skipping {} for user {} ({}): {}",
                    type, userId, userTypeUpper, e.getMessage());
            }
        }
    }

    @Override
    public List<java.util.Map<String, Object>> getNotificationPreferences(UUID userId, String userType) {
        List<NotificationPreference> prefs = preferenceRepository.findAllByUserIdAndUserType(userId, userType.toUpperCase());
        // If no preferences yet, return defaults for all types
        if (prefs.isEmpty()) {
            return java.util.Arrays.stream(NotificationType.values())
                .map(type -> {
                    java.util.Map<String, Object> map = new java.util.LinkedHashMap<>();
                    map.put("notificationType", type.name());
                    map.put("inAppEnabled", true);
                    map.put("pushEnabled", true);
                    map.put("locked", type.isLocked());
                    return map;
                })
                .collect(java.util.stream.Collectors.toList());
        }
        return prefs.stream()
            .map(p -> {
                java.util.Map<String, Object> map = new java.util.LinkedHashMap<>();
                map.put("notificationType", p.getNotificationType().name());
                map.put("inAppEnabled", p.getInAppEnabled());
                map.put("pushEnabled", p.getPushEnabled());
                map.put("locked", p.getNotificationType().isLocked());
                return map;
            })
            .collect(java.util.stream.Collectors.toList());
    }

    @Override
    public void updateNotificationPreference(UUID userId, String userType, UpdateNotificationPreferenceRequest request) {
        String userTypeUpper = userType == null ? null : userType.toUpperCase();
        String notifTypeUpper = request.getNotificationType() == null
            ? null : request.getNotificationType().toUpperCase();
        Optional<NotificationPreference> pref = preferenceRepository
            .findByUserIdAndUserTypeAndNotificationType(userId, userTypeUpper, notifTypeUpper);
        if (pref.isEmpty()) {
            throw new NotFoundException("Preference not found");
        }
        NotificationPreference p = pref.get();
        NotificationType type = NotificationType.valueOf(request.getNotificationType().toUpperCase());
        if (type.isLocked()) {
            throw new ForbiddenException("This notification type is locked and cannot be changed");
        }
        p.setInAppEnabled(request.getInAppEnabled());
        p.setPushEnabled(request.getPushEnabled());
        preferenceRepository.save(p);
    }
}
