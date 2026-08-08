package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.util.UUID;

/**
 * JPA Entity for the "notification_preferences" table.
 *
 * One row per user per notification type.
 * Controls whether the user receives in-app notifications and Android push (FCM).
 *
 * isLocked = true -> user cannot disable this type (e.g. account_approved, account_rejected, payment_success).
 * NotificationService reads these preferences before sending any notification.
 *
 * Default rows are created for a user when their account is first activated.
 * Locked types: account_approved, account_rejected, payment_success, payment_failed
 */

@Entity
@Table(name = "notification_preferences",
       uniqueConstraints = @UniqueConstraint(columnNames = {"user_id", "notification_type"}))
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class NotificationPreference {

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
    @Column(name = "notification_type", nullable = false, length = 60)
    private NotificationType notificationType;

    /** Whether this notification type shows in-app. Default true. */
    @Column(name = "in_app_enabled", nullable = false)
    private Boolean inAppEnabled;

    /** Whether Android FCM push is sent. Default true. iOS always ignores this. */
    @Column(name = "push_enabled", nullable = false)
    private Boolean pushEnabled;

    @PrePersist
    protected void onCreate() {
        if (id == null) id = UUID.randomUUID();
        if (inAppEnabled == null) inAppEnabled = true;
        if (pushEnabled == null) pushEnabled = true;
    }
}
