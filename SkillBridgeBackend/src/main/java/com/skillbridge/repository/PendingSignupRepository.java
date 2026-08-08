package com.skillbridge.repository;

import com.skillbridge.model.PendingSignup;
import com.skillbridge.model.UserType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface PendingSignupRepository extends JpaRepository<PendingSignup, UUID> {

    /** Used by the confirmation + payment endpoints to look up a pending signup by its token. */
    Optional<PendingSignup> findByToken(String token);

    /** Used to enforce "one pending signup per (email, userType)" — a re-signup overwrites. */
    Optional<PendingSignup> findByEmailIgnoreCaseAndUserType(String email, UserType userType);

    /**
     * Cheap existence probe used by the /api/auth/check-email endpoint —
     * hits the unique index on (lower(email), user_type) and returns a
     * single boolean with no entity loading. Faster than findByEmail*
     * and avoids passing entities through Hibernate's L1 cache for what
     * the caller throws away. We don't filter on userType so a pending
     * signup of ANY role counts as "taken".
     */
    boolean existsByEmailIgnoreCase(String email);

    /**
     * Find every pending signup for a given email regardless of
     * userType. Used by the admin approval flow to clean up duplicate
     * pending applications when one of them is approved (e.g. user
     * signed up as STUDENT first, then again as OTHER_USER while the
     * STUDENT one was still pending — approving STUDENT should drop
     * the OTHER_USER row so the user can't resurrect it).
     */
    List<PendingSignup> findAllByEmailIgnoreCase(String email);

    /** Used by the daily cleanup job to delete stale pending signups. */
    List<PendingSignup> findAllByExpiresAtBefore(OffsetDateTime cutoff);

    /**
     * Bulk-delete every pending signup for the given email, regardless of
     * userType, as a single SQL DELETE. Replaces the old "loop every
     * UserType, load each row, call entity.delete()" pattern in
     * SignupController#startSignup, which was racing on rapid double-clicks
     * of the Create-account button: two concurrent /signup/start calls
     * would each load the same row, both queue a delete in their
     * persistence context, and the second one's flush would explode with
     * an ObjectOptimisticLockingFailureException ("Batch update returned
     * unexpected row count from update [0]; actual row count: 0;
     * expected: 1").
     *
     * <p>Issued as a bulk JPQL update so:
     *   • zero matching rows is a no-op (returns 0), not an exception;
     *   • no entities go through the persistence context, so the
     *     SensitiveStringConverter on {@code password} is never invoked
     *     for this path (one fewer surface for non-determinism to bite);
     *   • exactly one round-trip to the DB.
     *
     * <p>Requires the surrounding method to be {@code @Transactional}
     * (it already is in SignupController), which is what the
     * {@code @Modifying(clearAutomatically=true)} flag relies on to flush
     * the L1 cache so the subsequent {@code save(newPending)} sees the
     * post-delete state.
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from PendingSignup ps where lower(ps.email) = lower(?1)")
    int deleteAllByEmailIgnoreCase(String email);
}
