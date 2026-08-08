package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * JPA Entity for the "jobs" table.
 *
 * Jobs posted by businesses. Only businesses with isActive=true can post jobs.
 *
 * Status flow (controlled ONLY by the business, never by admin or applicants):
 *   OPEN -> IN_PROGRESS -> COMPLETED
 *   OPEN -> CANCELLED (business cancels)
 *
 * When status -> COMPLETED:
 *   - assignedUserId and assignedUserType are set (who did the work)
 *   - completedAt is set
 *   - Job moves to history for both business and the assigned user
 *   - Both parties can now leave reviews for each other
 *
 * Open jobs appear in public job listing.
 * Completed jobs appear only in job history pages.
 */

@Entity
@Table(name = "jobs")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class Job {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    /** The business that posted this job. Required. On delete -> cascade. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "business_id", nullable = false)
    private Business business;

    @Column(name = "title", nullable = false, length = 255)
    private String title;

    @Column(name = "description", nullable = false)
    private String description;

    @Column(name = "requirements")
    private String requirements;

    /** All 3 location fields are pre-filled (grey) with the business location,
     *  but can be overwritten if the job is in a different place. */
    @Column(name = "job_city", nullable = false, length = 100)
    private String jobCity;

    @Column(name = "job_country", nullable = false, length = 100)
    private String jobCountry;

    @Column(name = "job_address", nullable = false)
    private String jobAddress;

    /** ONSITE, REMOTE, or HYBRID. */
    @Enumerated(EnumType.STRING)
    @Column(name = "work_mode", length = 20)
    private WorkMode workMode;

    @Column(name = "wage_amount", precision = 10, scale = 2)
    private BigDecimal wageAmount;

    @Enumerated(EnumType.STRING)
    @Column(name = "wage_type", length = 20)
    private WageType wageType;

    /** Currency code, e.g. "EUR", "USD", "ALL". */
    @Column(name = "currency", length = 3)
    private String currency;

    @Column(name = "estimated_hours_per_week")
    private Short estimatedHoursPerWeek;

    @Column(name = "estimated_duration_days")
    private Integer estimatedDurationDays;

    @Column(name = "start_date")
    private LocalDate startDate;

    /** Application deadline. Open jobs past this date are excluded from listings. */
    @Column(name = "deadline")
    private LocalDate deadline;

    /** Job status. Only the owning business can change this. */
    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private JobStatus status;

    /**
     * UUID of the student or other_user assigned to this job.
     * Set when business marks job as COMPLETED.
     */
    @Column(name = "assigned_user_id")
    private UUID assignedUserId;

    @Enumerated(EnumType.STRING)
    @Column(name = "assigned_user_type", length = 20)
    private UserType assignedUserType;

    @Column(name = "completed_at")
    private OffsetDateTime completedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        if (id == null) id = UUID.randomUUID();
        OffsetDateTime now = OffsetDateTime.now();
        createdAt = now;
        updatedAt = now;
        if (status == null) status = JobStatus.OPEN;
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = OffsetDateTime.now();
    }
}
