package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * JPA Entity for the "reports" table.
 *
 * Filed by any authenticated user (student, other_user, business) against any other user.
 * No status tracking — admin either dismisses all reports for a user or deletes their account.
 *
 * Admin panel shows users ranked by number of reports received (most-reported first).
 * Clicking a user shows all individual reports against them.
 *
 * When a report is created:
 *   - All active admins with 'manage_reports' permission receive a notification
 *
 * reason values: 'inappropriate_behavior', 'fraud', 'spam', 'harassment', 'fake_account', 'other'
 */

@Entity
@Table(name = "reports")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class Report {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "reporter_id", nullable = false)
    private UUID reporterId;

    /** Values: 'student', 'other_user', 'business' */
    @Enumerated(EnumType.STRING)
    @Column(name = "reporter_type", nullable = false, length = 20)
    private UserType reporterType;

    @Column(name = "reported_user_id", nullable = false)
    private UUID reportedUserId;

    /** Values: 'student', 'other_user', 'business' */
    @Enumerated(EnumType.STRING)
    @Column(name = "reported_user_type", nullable = false, length = 20)
    private UserType reportedUserType;

    /** Values: 'inappropriate_behavior', 'fraud', 'spam', 'harassment', 'fake_account', 'other' */
    @Enumerated(EnumType.STRING)
    @Column(name = "reason", nullable = false, length = 30)
    private ReportReason reason;

    @Column(name = "description")
    private String description;

    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        if (id == null) id = UUID.randomUUID();
        createdAt = OffsetDateTime.now();
    }
}
