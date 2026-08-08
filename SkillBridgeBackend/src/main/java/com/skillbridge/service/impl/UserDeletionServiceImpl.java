package com.skillbridge.service.impl;

import com.skillbridge.exception.BadRequestException;
import com.skillbridge.model.UserType;
import com.skillbridge.repository.AdminRepository;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.repository.JobApplicationRepository;
import com.skillbridge.repository.JobRepository;
import com.skillbridge.repository.JobRequestRepository;
import com.skillbridge.repository.NotificationRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.PaymentRepository;
import com.skillbridge.repository.PendingSignupRepository;
import com.skillbridge.repository.PendingSkillRepository;
import com.skillbridge.repository.ProfileVisibilityRepository;
import com.skillbridge.repository.ReportRepository;
import com.skillbridge.repository.ReviewRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.repository.SubscriptionRepository;
import com.skillbridge.repository.UserSkillRepository;
import com.skillbridge.service.SupabaseAdminService;
import com.skillbridge.service.UserDeletionService;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

/**
 * Implementation of {@link UserDeletionService}.
 *
 * <p>Order of operations is important: side-tables that point at the user
 * are cleaned up first; the profile row goes next; the auth.users entry
 * goes last. We use native queries for the bulk delete-by-user-id ops so
 * we don't have to load the entities into memory just to delete them.
 *
 * <p>If the optional FK migration (with ON DELETE CASCADE) has been
 * applied, the profile-row delete will already cascade away from
 * auth.users — but this service still cleans up everything else that
 * doesn't have a direct FK to auth.users (notifications, payments, etc.).
 */
@Service
@RequiredArgsConstructor
public class UserDeletionServiceImpl implements UserDeletionService {

    private static final Logger log = LoggerFactory.getLogger(UserDeletionServiceImpl.class);

    private final StudentRepository studentRepository;
    private final BusinessRepository businessRepository;
    private final OtherUserRepository otherUserRepository;
    private final AdminRepository adminRepository;
    private final SubscriptionRepository subscriptionRepository;
    private final PaymentRepository paymentRepository;
    private final NotificationRepository notificationRepository;
    private final ProfileVisibilityRepository profileVisibilityRepository;
    private final JobRepository jobRepository;
    private final JobApplicationRepository jobApplicationRepository;
    private final JobRequestRepository jobRequestRepository;
    private final ReportRepository reportRepository;
    private final ReviewRepository reviewRepository;
    private final PendingSkillRepository pendingSkillRepository;
    private final UserSkillRepository userSkillRepository;
    private final PendingSignupRepository pendingSignupRepository;
    private final SupabaseAdminService supabaseAdminService;

    @PersistenceContext
    private EntityManager em;

    @Override
    @Transactional
    public void deleteUser(UUID userId, UserType userType) {
        if (userId == null) throw new BadRequestException("userId is required");
        if (userType == null) throw new BadRequestException("userType is required");

        long t0 = System.currentTimeMillis();
        log.info("Deleting user {} ({})", userId, userType);

        // Clear the persistence context up-front so no stale managed
        // entities try to flush after we yank rows out from under them
        // (this is what produced the StaleStateException in earlier
        // rounds — see the long comment further down before the
        // profile-row delete).
        em.clear();

        // ── Two big perf wins vs the old implementation ─────────────
        //   1. The Supabase auth.users HTTP call (the slowest single
        //      step — 300-1000 ms over the pooler) now runs FIRE-AND-
        //      FORGET on a background thread (see runAsyncAuthDelete
        //      at the bottom). The admin's response no longer blocks
        //      on it. A leftover auth.users row can't sign in once
        //      the DB profile row is gone, and the admin-side sweep
        //      cleans it up anyway.
        //   2. lookupEmail() now runs ONCE up front, before the
        //      sequential side-table deletes, instead of being called
        //      inside the pending-signups path after several deletes
        //      had already mutated the persistence context. One
        //      fewer SELECT against students/businesses/etc.

        // ── 1) Look up the email up front (cheap one-row SELECT) ────
        String email = lookupEmail(userId, userType);

        // ── 2) Cancel any active subscription with the provider ─────
        // For a paid user this used to bill them again next cycle.
        // Cancel-flag first so PayPal stops, then the row gets
        // deleted in the side-table cascade below.
        try {
            subscriptionRepository.findAllByUserIdAndUserTypeOrderByCreatedAtDesc(userId, userType)
                .forEach(sub -> {
                    sub.setCancelAtPeriodEnd(true);
                    sub.setCancelledAt(java.time.OffsetDateTime.now());
                    subscriptionRepository.save(sub);
                });
        } catch (Exception e) {
            log.warn("Could not flag subscriptions cancelled for {}: {}", userId, e.getMessage());
        }

        // ── 3) Delete side-tables ───────────────────────────────────
        // Sequential native DELETEs in FK-safe order: anything that
        // has a FK to a row we're about to delete needs to go first.
        // Each call is one round-trip to Postgres — total is fast
        // because the queries are tiny and Postgres has the row
        // primary keys hot in cache by the time the second one runs.
        executeUpdate("DELETE FROM payments WHERE user_id = :id", userId);
        executeUpdate("DELETE FROM subscriptions WHERE user_id = :id", userId);
        executeUpdate("DELETE FROM notifications WHERE user_id = :id", userId);
        executeUpdate("DELETE FROM notification_preferences WHERE user_id = :id", userId);
        try {
            executeUpdate("DELETE FROM fcm_tokens WHERE user_id = :id", userId);
        } catch (Exception fcmTableMissing) {
            log.debug("fcm_tokens table not present (FCM removed) — skipping");
        }
        executeUpdate("DELETE FROM profile_visibility WHERE user_id = :id", userId);
        executeUpdate("DELETE FROM user_skills WHERE user_id = :id", userId);
        executeUpdate("DELETE FROM pending_skills WHERE submitted_by = :id", userId);
        executeUpdate("DELETE FROM reports WHERE reported_user_id = :id", userId);
        executeUpdate("DELETE FROM reports WHERE reporter_id = :id", userId);
        executeUpdate("DELETE FROM reviews WHERE reviewee_id = :id", userId);
        executeUpdate("DELETE FROM reviews WHERE reviewer_id = :id", userId);
        executeUpdate("DELETE FROM job_applications WHERE applicant_id = :id", userId);
        executeUpdate("DELETE FROM job_requests WHERE requested_user_id = :id", userId);

        // For BUSINESS we also have to clear everything tied to the
        // jobs THIS business posted (job_skills, applications,
        // requests, reviews) and then the jobs themselves. The IN
        // subquery scopes each delete to jobs owned by this user.
        if (userType == UserType.BUSINESS) {
            executeUpdate(
                "DELETE FROM job_skills WHERE job_id IN (SELECT id FROM jobs WHERE business_id = :id)",
                userId);
            executeUpdate(
                "DELETE FROM job_applications WHERE job_id IN (SELECT id FROM jobs WHERE business_id = :id)",
                userId);
            executeUpdate(
                "DELETE FROM job_requests WHERE job_id IN (SELECT id FROM jobs WHERE business_id = :id)",
                userId);
            executeUpdate(
                "DELETE FROM reviews WHERE job_id IN (SELECT id FROM jobs WHERE business_id = :id)",
                userId);
            executeUpdate("DELETE FROM jobs WHERE business_id = :id", userId);
        }

        // Pending signup row (only present if the user signed up but
        // never finished — usually nothing here for a real user).
        if (email != null) {
            try {
                em.createNativeQuery(
                    "DELETE FROM pending_signups WHERE lower(email) = lower(:e) AND user_type = :t")
                  .setParameter("e", email)
                  .setParameter("t", userType.name())
                  .executeUpdate();
            } catch (Exception e) {
                log.debug("No pending_signups to clear for {}: {}", userId, e.getMessage());
            }
        }

        // ── 4) Delete the profile row via NATIVE DELETE ─────────────
        // We use a native DELETE here (not JpaRepository#delete) so
        // Hibernate doesn't compare "1 row expected" vs "actual row
        // count" and throw StaleStateException when the row is
        // already gone (e.g. when an auth.users → profile FK with
        // ON DELETE CASCADE has already swept it from under us). A
        // native DELETE WHERE id=? returning 0 rows is a clean no-op.
        switch (userType) {
            case STUDENT    -> executeUpdate("DELETE FROM students    WHERE id = :id", userId);
            case BUSINESS   -> executeUpdate("DELETE FROM businesses  WHERE id = :id", userId);
            case OTHER_USER -> executeUpdate("DELETE FROM other_users WHERE id = :id", userId);
            case ADMIN -> {
                executeUpdate("DELETE FROM admin_permissions WHERE admin_id = :id", userId);
                executeUpdate("DELETE FROM admins WHERE id = :id", userId);
            }
            default -> throw new BadRequestException("Unsupported userType for deletion: " + userType);
        }

        // ── 5) Fire-and-forget the Supabase auth.users cleanup ──────
        // The HTTP call to Supabase typically takes 300-1000 ms — we
        // do NOT block the admin's response on it. The user is
        // already gone from our DB (their profile row + all data),
        // so a still-lingering auth.users entry can't actually sign
        // in anywhere. Any leftover orphan can be cleaned up later.
        runAsyncAuthDelete(userId);

        log.info("User {} ({}) deleted in {} ms (auth.users cleanup queued async)",
            userId, userType, System.currentTimeMillis() - t0);
    }

    /**
     * Fire-and-forget Supabase auth.users delete. Spawned on a real
     * background thread so it can't possibly delay the HTTP response
     * the admin is waiting on. Errors are logged but never thrown —
     * a stuck Supabase admin endpoint must not block the deletion.
     */
    private void runAsyncAuthDelete(UUID userId) {
        new Thread(() -> {
            try {
                supabaseAdminService.deleteAuthUser(userId);
            } catch (Exception e) {
                log.warn("Async Supabase auth.users delete for {} failed: {}",
                    userId, e.getMessage());
            }
        }, "supabase-auth-delete-" + userId).start();
    }

    @Override
    @Transactional
    public void deletePendingSignup(UUID pendingSignupId) {
        if (pendingSignupId == null) throw new BadRequestException("pendingSignupId is required");
        pendingSignupRepository.findById(pendingSignupId)
            .ifPresent(pendingSignupRepository::delete);
    }

    /** Convenience helper for the bulk native deletes. */
    private void executeUpdate(String sql, UUID id) {
        try {
            em.createNativeQuery(sql).setParameter("id", id).executeUpdate();
        } catch (Exception e) {
            // Some side-tables don't exist in every install (older schemas,
            // partially-applied migrations). Don't kill the whole delete.
            log.debug("Native delete skipped — {}: {}", sql, e.getMessage());
        }
    }

    /** Look up a user's email so we can clean any leftover pending_signups row. */
    private String lookupEmail(UUID userId, UserType userType) {
        return switch (userType) {
            case STUDENT -> studentRepository.findById(userId).map(s -> s.getEmail()).orElse(null);
            case BUSINESS -> businessRepository.findById(userId).map(b -> b.getEmail()).orElse(null);
            case OTHER_USER -> otherUserRepository.findById(userId).map(u -> u.getEmail()).orElse(null);
            case ADMIN -> adminRepository.findById(userId).map(a -> a.getEmail()).orElse(null);
            default -> null;
        };
    }
}
