package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * JPA Entity for the "reviews" table.
 *
 * Mutual star ratings between businesses and workers, always tied to a completed job.
 *
 * Either side can leave a review:
 *   - Business reviews a student/other_user who did the job
 *   - Student/other_user reviews the business they worked for
 *
 * Constraints:
 *   - Job must be completed (status = 'completed')
 *   - Only one review per reviewer per job
 *   - stars must be 1–5
 *
 * The displayed average star rating on profiles is computed at query time
 * using AVG(stars) — NOT stored in any table.
 */

@Entity
@Table(name = "reviews",
       uniqueConstraints = @UniqueConstraint(columnNames = {"reviewer_id", "job_id"}))
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class Review {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "reviewer_id", nullable = false)
    private UUID reviewerId;

    /** Values: 'student', 'other_user', 'business' */
    @Enumerated(EnumType.STRING)
    @Column(name = "reviewer_type", nullable = false, length = 20)
    private UserType reviewerType;

    @Column(name = "reviewee_id", nullable = false)
    private UUID revieweeId;

    /** Values: 'student', 'other_user', 'business' */
    @Enumerated(EnumType.STRING)
    @Column(name = "reviewee_type", nullable = false, length = 20)
    private UserType revieweeType;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "job_id", nullable = false)
    private Job job;

    /** Star rating 1–5. Validated at service level and by DB CHECK constraint. */
    @Column(name = "stars", nullable = false)
    private Short stars;

    /** Optional written review. Shown on reviewee's profile. */
    @Column(name = "comment")
    private String comment;

    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        if (id == null) id = UUID.randomUUID();
        createdAt = OffsetDateTime.now();
    }
}
