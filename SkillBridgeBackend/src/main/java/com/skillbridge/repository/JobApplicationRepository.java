package com.skillbridge.repository;

import com.skillbridge.model.ApplicationStatus;
import com.skillbridge.model.JobApplication;
import com.skillbridge.model.UserType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * IMPORTANT: enum fields take enum parameters.
 *
 * Hibernate 6 enforces strict type matching between query parameters and
 * the field they're compared to. {@code applicantType} is
 * {@code @Enumerated(STRING) UserType}; {@code status} is
 * {@code @Enumerated(STRING) ApplicationStatus}. Passing a {@code String}
 * triggers `InvalidDataAccessApiUsageException`. Convert at the call site:
 *   - {@code UserType.STUDENT} or {@code UserType.valueOf(role.toUpperCase())}
 *   - {@code ApplicationStatus.PENDING} etc.
 */
@Repository
public interface JobApplicationRepository extends JpaRepository<JobApplication, UUID> {

    /** Return all applications for a given job. */
    List<JobApplication> findAllByJobId(UUID jobId);

    /** Batch variant — return every JobApplication row for the listed job
     *  ids. Used by list-view endpoints that need a per-job applicant
     *  count without firing one COUNT query per job. */
    List<JobApplication> findAllByJobIdIn(java.util.Collection<UUID> jobIds);

    /** Find a specific application by job and applicant. */
    Optional<JobApplication> findByJobIdAndApplicantId(UUID jobId, UUID applicantId);

    /** Return all applications submitted by a user. */
    List<JobApplication> findAllByApplicantIdAndApplicantType(UUID applicantId, UserType applicantType);

    /** Return all applications for a job with the given status. */
    List<JobApplication> findAllByJobIdAndStatus(UUID jobId, ApplicationStatus status);

    /**
     * Return every application received across every job owned by the
     * given business, newest first. Powers the business-side
     * "Applications received" page so a business can see all
     * applications in one place without clicking through job by job.
     */
    List<JobApplication> findAllByJob_Business_IdOrderByAppliedAtDesc(UUID businessId);
}
