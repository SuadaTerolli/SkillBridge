package com.skillbridge.repository;

import com.skillbridge.model.ApprovalStatus;
import com.skillbridge.model.PendingSkill;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface PendingSkillRepository extends JpaRepository<PendingSkill, Integer> {

    /** Return all pending skill submissions with the given status. */
    List<PendingSkill> findAllByStatus(ApprovalStatus status);

    /** Find a pending submission by name and status. */
    Optional<PendingSkill> findByNameIgnoreCaseAndStatus(String name, ApprovalStatus status);

    /** Return all submissions by a user with a specific status. */
    List<PendingSkill> findBySubmittedByAndStatus(UUID userId, ApprovalStatus status);

    /** Return all submissions targeting a particular job. */
    List<PendingSkill> findByTargetJobIdAndStatus(UUID targetJobId, ApprovalStatus status);

    /**
     * Null out the {@code target_job_id} on every pending row that
     * pointed at the given job. Used when a job is deleted so the
     * pending submissions don't keep a dangling reference. We keep the
     * rows themselves so the admin can still approve / reject the
     * skill suggestion — it just won't auto-attach to anything.
     */
    @Modifying
    @Transactional
    @Query("UPDATE PendingSkill p SET p.targetJobId = NULL WHERE p.targetJobId = :jobId")
    int clearTargetJobId(@Param("jobId") UUID jobId);
}
