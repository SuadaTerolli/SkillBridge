package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * JPA Entity for the "job_applications" table.
 *
 * Created when a student or other_user applies to an open job.
 * One application per user per job.
 *
 * Status flow:
 *   pending -> accepted (business accepts this applicant, all others -> rejected)
 *   pending -> rejected (business declines)
 *   pending -> withdrawn (user withdraws their own application)
 *
 * applicantType distinguishes: 'student' or 'other_user'
 *
 * When business accepts one applicant:
 *   - All other pending applications for the same job are set to 'rejected'
 *   - Notifications sent to all affected applicants
 */

@Entity
@Table(name = "job_applications",
       uniqueConstraints = @UniqueConstraint(columnNames = {"job_id", "applicant_id"}))
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class JobApplication {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "job_id", nullable = false)
    private Job job;

    @Column(name = "applicant_id", nullable = false)
    private UUID applicantId;

    /** Values: 'student', 'other_user' */
    @Enumerated(EnumType.STRING)
    @Column(name = "applicant_type", nullable = false, length = 20)
    private UserType applicantType;

    /** Values: 'pending', 'accepted', 'rejected', 'withdrawn' */
    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private ApplicationStatus status;

    @Column(name = "applied_at", nullable = false, updatable = false)
    private OffsetDateTime appliedAt;

    @Column(name = "responded_at")
    private OffsetDateTime respondedAt;

    @PrePersist
    protected void onCreate() {
        if (id == null) id = UUID.randomUUID();
        appliedAt = OffsetDateTime.now();
        if (status == null) status = ApplicationStatus.PENDING;
    }
}
