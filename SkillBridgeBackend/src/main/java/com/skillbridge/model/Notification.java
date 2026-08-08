package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * JPA Entity for the "notifications" table.
 *
 * All in-app notifications for all user types (student, other_user, business, admin).
 *
 * Before inserting, NotificationService checks notification_preferences for the recipient.
 * If the user has disabled in_app_enabled for this type -> skip insert.
 * If user has push_enabled and has an Android FCM token -> also send FCM push.
 * iOS users: in-app only (no FCM).
 *
 * referenceType + referenceId allow frontend to deep-link to the relevant screen when tapped.
 */

@Entity
@Table(name = "notifications")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class Notification {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    /** Values: 'student', 'other_user', 'business', 'admin' */
    @Enumerated(EnumType.STRING)
    @Column(name = "user_type", nullable = false, length = 20)
    private UserType userType;

    @Enumerated(EnumType.STRING)
    @Column(name = "type", nullable = false, length = 60)
    private NotificationType type;

    /** Short title shown in the notification. */
    @Column(name = "title", nullable = false, length = 255)
    private String title;

    /** Full notification message body. */
    @Column(name = "message", nullable = false)
    private String message;

    /** False = unread (counts toward badge). True = user has seen it. */
    @Column(name = "is_read", nullable = false)
    private Boolean isRead;

    /**
     * Timestamp the user tapped this notification (flipping isRead → true).
     * Null while the row is still unread. The {@code NotificationCleanupScheduler}
     * deletes rows where {@code readAt} is more than 24h in the past so the
     * notifications page doesn't grow forever — users only ever see unread
     * rows plus things they've read in the last day.
     */
    @Column(name = "read_at")
    private OffsetDateTime readAt;

    @Enumerated(EnumType.STRING)
    @Column(name = "reference_type", length = 30)
    private ReferenceType referenceType;

    /** Related entity ID for deep linking when notification is tapped. */
    @Column(name = "reference_id")
    private UUID referenceId;

    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        if (id == null) id = UUID.randomUUID();
        createdAt = OffsetDateTime.now();
        if (isRead == null) isRead = false;
    }
}
