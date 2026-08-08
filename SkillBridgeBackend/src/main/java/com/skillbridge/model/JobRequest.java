package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * JPA Entity for the "job_requests" table.
 *
 * Created when a business directly requests a specific student or other_user for a job.
 * Different from JobApplication: the business initiates, not the user.
 * No message — just the request.
 * One request per user per job.
 *
 * Status flow:
 *   pending -> accepted (user agrees to do the job)
 *   pending -> rejected (user declines)
 *
 * When user accepts:
 *   - job status -> 'in_progress'
 *   - business gets notification
 */

@Entity
@Table(name = "job_requests",
       uniqueConstraints = @UniqueConstraint(columnNames = {"job_id", "requested_user_id"}))
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class JobRequest {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "job_id", nullable = false)
    private Job job;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "business_id", nullable = false)
    private Business business;

    @Column(name = "requested_user_id", nullable = false)
    private UUID requestedUserId;

    /** Values: 'student', 'other_user' */
    @Enumerated(EnumType.STRING)
    @Column(name = "requested_user_type", nullable = false, length = 20)
    private UserType requestedUserType;

    /** Values: 'pending', 'accepted', 'rejected' */
    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private RequestStatus status;

    @Column(name = "requested_at", nullable = false, updatable = false)
    private OffsetDateTime requestedAt;

    @Column(name = "responded_at")
    private OffsetDateTime respondedAt;

    @PrePersist
    protected void onCreate() {
        if (id == null) id = UUID.randomUUID();
        requestedAt = OffsetDateTime.now();
        if (status == null) status = RequestStatus.PENDING;
    }
}
