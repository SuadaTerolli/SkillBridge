package com.skillbridge.repository;

import com.skillbridge.model.Job;
import com.skillbridge.model.JobStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@Repository
public interface JobRepository extends JpaRepository<Job, UUID> {

    /** Return jobs with the given status and deadline after the provided date. */
    List<Job> findAllByStatusAndDeadlineAfter(JobStatus status, LocalDate today);

    /** Return all jobs posted by a specific business. */
    List<Job> findAllByBusinessId(UUID businessId);

    /** Return all jobs posted by a business with a specific status. */
    List<Job> findAllByBusinessIdAndStatus(UUID businessId, JobStatus status);

    /**
     * Returns all jobs with the given status where jobCity or jobCountry matches the location string.
     * Used for location-based job filtering in the public job listing.
     */
    @Query("SELECT j FROM Job j WHERE j.status = :status AND (j.jobCity = :location OR j.jobCountry = :location)")
    List<Job> findAllByStatusAndLocation(@Param("status") JobStatus status, @Param("location") String location);

    /**
     * Return open jobs with a future deadline for recommendation purposes.
     *
     * Note: the literal here MUST match the value Hibernate writes to the
     * `status` column. Because Job.status is `@Enumerated(STRING)`, that's
     * the uppercase enum name "OPEN" — not "open". Comparing against the
     * enum class itself (`com.skillbridge.model.JobStatus.OPEN`) is the
     * type-safe form and avoids any case-mismatch surprise.
     */
    @Query("SELECT j FROM Job j WHERE j.status = com.skillbridge.model.JobStatus.OPEN AND j.deadline >= :today")
    List<Job> findOpenJobsForRecommendation(LocalDate today);

    /** Return open jobs where deadline is null or not yet passed. Used for public listing. */
    @Query("SELECT j FROM Job j WHERE j.status = :status AND (j.deadline IS NULL OR j.deadline >= :today)")
    List<Job> findAllOpenWithDeadlineFilter(@Param("status") JobStatus status, @Param("today") LocalDate today);

    /** Return job IDs that have ALL of the given skill IDs attached. Used for skill-based filtering. */
    @Query(value = "SELECT j.id FROM jobs j " +
        "JOIN job_skills js ON j.id = js.job_id " +
        "WHERE js.skill_id IN :skillIds " +
        "GROUP BY j.id " +
        "HAVING COUNT(DISTINCT js.skill_id) = :skillCount",
        nativeQuery = true)
    List<UUID> findJobIdsHavingAllSkills(@Param("skillIds") List<Integer> skillIds, @Param("skillCount") long skillCount);

    /** Return completed jobs assigned to a specific user, newest first. Used for PDF export. */
    @Query("SELECT j FROM Job j WHERE j.assignedUserId = :userId AND j.status = :status ORDER BY j.completedAt DESC")
    List<Job> findCompletedByAssignedUserId(@Param("userId") UUID userId, @Param("status") JobStatus status);

    /** Return completed jobs posted by a business, newest first. Used for PDF export. */
    @Query("SELECT j FROM Job j WHERE j.business.id = :businessId AND j.status = :status ORDER BY j.completedAt DESC")
    List<Job> findCompletedByBusinessId(@Param("businessId") UUID businessId, @Param("status") JobStatus status);

    /** Count jobs by status for dashboard statistics. Pass the JobStatus enum. */
    long countByStatus(JobStatus status);
}
