package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * JPA Entity for the "pending_skills" table.
 *
 * When a student or other_user types a skill not in db,
 * it is submitted here for admin review instead of being added directly.
 *
 * Backend validation before insert:
 *   - min 2 characters
 *   - only letters, numbers, spaces, hyphens allowed
 *   - trimmed and lowercased
 *   - must not already exist in skills table (case-insensitive check)
 *   - must not already exist in pending_skills (prevent duplicate submissions)
 *
 * Admin actions:
 *   - Approve: INSERT into skills, DELETE from pending_skills, set status='approved'
 *   - Reject: just set status='rejected' (keep record for audit)
 */

@Entity
@Table(name = "pending_skills")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class PendingSkill {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id", nullable = false)
    private Integer id;

    @Column(name = "name", nullable = false, length = 100)
    private String name;

    /**
     * Optional UUID of the user (student / other_user / business) who
     * submitted the skill. Nullable because admin-direct adds, system
     * suggestions, or imports may not have an associated submitter.
     * When non-null, the approval flow uses it together with
     * {@link #submittedByType} to attach the freshly-approved Skill to
     * the right account (user_skills for STUDENT/OTHER_USER) and to
     * route the "approved / rejected" notification back to the right
     * inbox.
     */
    @Column(name = "submitted_by")
    private UUID submittedBy;

    /**
     * Optional companion to {@link #submittedBy}. Values: STUDENT,
     * OTHER_USER, BUSINESS, ADMIN. Nullable for the same reason
     * {@link #submittedBy} is — when there's no submitter (e.g. an
     * admin types a new skill directly into the master list), no type
     * makes sense either.
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "submitted_by_type", length = 20)
    private UserType submittedByType;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private ApprovalStatus status;

    /**
     * Optional UUID of the job this skill was submitted FROM.
     *
     * When a BUSINESS suggests a new skill while posting (or editing)
     * a job, the post-job form passes the in-flight job's id here.
     * When an admin approves the pending row, the approval handler
     * also attaches the freshly-created Skill to that job via a
     * job_skills row (see SkillServiceImpl.approveSkill).
     *
     * Always nullable — students and other_users can also submit
     * skills (from their profile / job-search filters) and don't
     * have a job to attach to. Those rows leave this null and the
     * approve handler skips the job-attach step.
     *
     * Spring-managed schema: `spring.jpa.hibernate.ddl-auto=update`
     * auto-issues the matching ALTER TABLE on the first restart
     * after this field is added — no manual SQL needed.
     */
    @Column(name = "target_job_id")
    private UUID targetJobId;

    /** UUID of the admin who reviewed. Set when status changes from 'pending'. */
    @Column(name = "reviewed_by")
    private UUID reviewedBy;

    @Column(name = "reviewed_at")
    private OffsetDateTime reviewedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        createdAt = OffsetDateTime.now();
        if (status == null) status = ApprovalStatus.PENDING;
        if (name != null) name = name.toLowerCase().trim();
    }
}
