package com.skillbridge.repository;

import com.skillbridge.model.ApprovalStatus;
import com.skillbridge.model.Student;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface StudentRepository extends JpaRepository<Student, UUID> {

    /** Fetch a student profile by login email. */
    Optional<Student> findByEmail(String email);

    /** Fast existence probe — SELECT 1 against the unique index on email. */
    boolean existsByEmail(String email);

    /** Return students filtered by approval status. Pass the ApprovalStatus
     *  ENUM, not a string — Hibernate 6 won't accept the implicit conversion
     *  for `@Enumerated(STRING)` fields and will throw
     *  `InvalidDataAccessApiUsageException`. */
    List<Student> findAllByApprovalStatus(ApprovalStatus status);

    /** Return all active student accounts. */
    List<Student> findAllByIsActiveTrue();

    /** Return students by city. */
    List<Student> findAllByCity(String city);

    /** Count students by approval status. Pass the ApprovalStatus enum. */
    long countByApprovalStatus(ApprovalStatus status);

    /** Return students whose account expiration date is before the given timestamp. */
    List<Student> findAllByAccountExpiresAtBefore(OffsetDateTime date);

    /** Return active approved students whose account expires within a given window. */
    @Query("SELECT s FROM Student s WHERE s.accountExpiresAt >= :from AND s.accountExpiresAt <= :to AND s.isActive = true AND s.approvalStatus = :status")
    List<Student> findExpiringStudentAccounts(
        @Param("from") OffsetDateTime from,
        @Param("to") OffsetDateTime to,
        @Param("status") ApprovalStatus status);

    /**
     * Find students whose account end date has actually passed AND who are
     * still flagged active + approved — i.e. accounts that need to flip
     * to inactive on tonight's scheduler run. Driven by
     * {@code SubscriptionExpiryScheduler.deactivateExpiredStudents()}.
     *
     * <p>The {@code approvalStatus = :status} filter excludes students
     * who were never approved or were already rejected; we only want to
     * deactivate accounts that were enjoying full access right up to
     * the expiry. Once an admin re-approves a renewal a fresh
     * {@code accountExpiresAt} is set and this query stops matching them.
     */
    @Query("SELECT s FROM Student s WHERE s.accountExpiresAt IS NOT NULL " +
           "AND s.accountExpiresAt < :now AND s.isActive = true " +
           "AND s.approvalStatus = :status")
    List<Student> findExpiredApprovedActiveStudents(
        @Param("now") OffsetDateTime now,
        @Param("status") ApprovalStatus status);
}
