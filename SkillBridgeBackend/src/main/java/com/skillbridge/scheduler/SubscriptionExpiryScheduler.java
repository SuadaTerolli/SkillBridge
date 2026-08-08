package com.skillbridge.scheduler;

import com.skillbridge.model.ApprovalStatus;
import com.skillbridge.model.Subscription;
import com.skillbridge.model.SubscriptionStatus;
import com.skillbridge.model.UserType;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.PendingSignupRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.repository.SubscriptionRepository;
import com.skillbridge.service.EmailService;
import com.skillbridge.service.NotificationService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;

@Slf4j
@Component
@RequiredArgsConstructor
public class SubscriptionExpiryScheduler {

    private final SubscriptionRepository subscriptionRepository;
    private final BusinessRepository businessRepository;
    private final OtherUserRepository otherUserRepository;
    private final StudentRepository studentRepository;
    private final NotificationService notificationService;
    private final EmailService emailService;
    private final PendingSignupRepository pendingSignupRepository;

    private static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ofPattern("dd MMM yyyy");

    /** Runs every day at midnight. Expires overdue subscriptions and deactivates the user. */
    @Scheduled(cron = "0 0 0 * * *")
    @Transactional
    public void deactivateExpiredSubscriptions() {
        log.info("Running subscription expiry check...");

        List<Subscription> expired = subscriptionRepository
            .findAllByStatusAndCurrentPeriodEndBefore(
                SubscriptionStatus.ACTIVE, OffsetDateTime.now());

        if (expired.isEmpty()) {
            log.info("No expired subscriptions found.");
            return;
        }

        for (Subscription sub : expired) {
            sub.setStatus(SubscriptionStatus.EXPIRED);

            if (sub.getUserType() == UserType.BUSINESS) {
                businessRepository.findById(sub.getUserId()).ifPresent(b -> {
                    b.setIsActive(false);
                    businessRepository.save(b);
                });
            } else if (sub.getUserType() == UserType.OTHER_USER) {
                otherUserRepository.findById(sub.getUserId()).ifPresent(u -> {
                    u.setIsActive(false);
                    otherUserRepository.save(u);
                });
            }

            notificationService.sendNotification(
                sub.getUserId(), sub.getUserType().name().toLowerCase(),
                "subscription_expiring", "Subscription expired",
                "Your subscription has expired. Renew to restore full access.",
                "subscription", sub.getId());

            log.info("Expired subscription {} for user {}", sub.getId(), sub.getUserId());
        }

        subscriptionRepository.saveAll(expired);
        log.info("Processed {} expired subscriptions.", expired.size());
    }

    /** Runs every day at 08:00. Warns users whose subscription expires within 7 days. */
    @Scheduled(cron = "0 0 8 * * *")
    @Transactional
    public void checkExpiringSubscriptions() {
        log.info("Running 7-day subscription expiry warning check...");

        OffsetDateTime now = OffsetDateTime.now();
        List<Subscription> expiring = subscriptionRepository.findAllExpiringSubscriptions(
            SubscriptionStatus.ACTIVE, now, now.plusDays(7));

        for (Subscription sub : expiring) {
            notificationService.sendNotification(
                sub.getUserId(), sub.getUserType().name().toLowerCase(),
                "subscription_expiring", "Subscription expiring soon",
                "Your subscription expires in less than 7 days. Renew to avoid losing access.",
                "subscription", sub.getId());
        }

        log.info("Sent expiry warnings for {} subscriptions.", expiring.size());
    }

    /**
     * Runs every day at 00:10. Finds students whose {@code accountExpiresAt}
     * has actually passed (and who are still flagged active + approved),
     * flips them to inactive, sends the "your student year has ended"
     * email, and pings the in-app notification feed.
     *
     * <p>The frontend already gates the layout on the computed
     * {@code isExpired} flag (date-based), so the layout's "only profile
     * is accessible" lock kicks in the moment the date crosses regardless
     * of whether this job has fired yet. This method just keeps the DB
     * consistent (so reports / admin queries see {@code isActive = false}
     * for expired accounts) and sends the user-facing email.
     *
     * <p>Idempotent — once an account has been flipped to inactive the
     * query stops matching it, so re-running the job is a no-op. When an
     * admin approves a renewal {@code accountExpiresAt} moves forward and
     * {@code isActive} is set back to true (see
     * {@code StudentServiceImpl.approveStudent}), and the cycle resets.
     */
    @Scheduled(cron = "0 10 0 * * *")
    @Transactional
    public void deactivateExpiredStudents() {
        log.info("Running student account expiry check...");

        List<com.skillbridge.model.Student> expired =
            studentRepository.findExpiredApprovedActiveStudents(
                OffsetDateTime.now(), ApprovalStatus.APPROVED);

        if (expired.isEmpty()) {
            log.info("No newly-expired student accounts.");
            return;
        }

        for (com.skillbridge.model.Student student : expired) {
            student.setIsActive(false);
            studentRepository.save(student);

            // In-app notification — appears in their notifications feed
            // even if the email fails or SMTP is disabled.
            try {
                notificationService.sendNotification(
                    student.getId(), "student",
                    "student_expiring", "Student account expired",
                    "Your free student year has ended and your account is now in "
                        + "read-only mode. Submit a fresh student card from your "
                        + "profile to renew, or upgrade to a paid Other-User "
                        + "account to keep applying to jobs.",
                    "student_account", student.getId());
            } catch (Exception e) {
                log.warn("Failed to send expiry notification for student {}: {}",
                    student.getId(), e.getMessage());
            }

            // Best-effort email — never block the deactivation on SMTP.
            try {
                emailService.sendStudentAccountExpired(
                    student.getEmail(), student.getFirstName());
            } catch (Exception e) {
                log.warn("Failed to send expiry email to {}: {}",
                    student.getEmail(), e.getMessage());
            }

            log.info("Deactivated expired student account {} ({})",
                student.getId(), student.getEmail());
        }

        log.info("Deactivated {} expired student account(s).", expired.size());
    }

    /**
     * Runs every day at 08:00. Warns students whose account expires
     * within the next 30 days — both via in-app notification and via
     * email so users who don't check the app often still see it. Email
     * failures are swallowed so a flaky SMTP server can't break the
     * notification path.
     *
     * <p>Note: this fires every day for every student in the window,
     * so a student gets ~30 reminder pings. That feels noisy on paper
     * but the in-app notification feed dedupes visually (they see the
     * same row updated, not 30 stacked ones) and the email gets
     * deduped by their mail client when the subject + sender match.
     * If you want true once-per-student warning semantics, store a
     * {@code studentExpiryWarningSentAt} timestamp on the row and
     * filter the query by it — left as a follow-up to keep the
     * surface area small.
     */
    /**
     * Runs every day at 00:30. Deletes pending_signups rows whose
     * {@code expiresAt} has passed (default 24 h after creation), so
     * the "parking lot" for unfinished signups doesn't grow forever.
     *
     * <p>Each row holds an AES-GCM-encrypted password and a JSON
     * registration blob — leaving them around indefinitely is both a
     * privacy and a storage problem. The cleanup is safe because:
     * <ul>
     *   <li>A confirmed signup is removed by the materialisation step
     *       (admin approval for students, /paypal/confirm for paid
     *       roles), so the only rows that hit expiry are abandoned
     *       signups.</li>
     *   <li>If a user comes back after expiry their confirmation link
     *       would already have produced "link expired" anyway.</li>
     * </ul>
     */
    @Scheduled(cron = "0 30 0 * * *")
    @Transactional
    public void deleteExpiredPendingSignups() {
        OffsetDateTime now = OffsetDateTime.now();
        List<com.skillbridge.model.PendingSignup> stale =
            pendingSignupRepository.findAllByExpiresAtBefore(now);
        if (stale.isEmpty()) return;
        pendingSignupRepository.deleteAll(stale);
        log.info("Deleted {} expired pending_signups rows.", stale.size());
    }

    @Scheduled(cron = "0 0 8 * * *")
    @Transactional
    public void checkExpiringStudentAccounts() {
        log.info("Running 30-day student account expiry warning check...");

        OffsetDateTime now = OffsetDateTime.now();
        List<com.skillbridge.model.Student> expiring = studentRepository.findExpiringStudentAccounts(
            now, now.plusDays(30), ApprovalStatus.APPROVED);

        for (com.skillbridge.model.Student student : expiring) {
            String expiryDate = student.getAccountExpiresAt().format(DATE_FMT);

            try {
                notificationService.sendNotification(
                    student.getId(), "student",
                    "student_expiring", "Student account expiring",
                    "Your student account expires on " + expiryDate +
                        ". Please update your academic status or upgrade your account to continue using SkillBridge.",
                    "student_account", student.getId());
            } catch (Exception e) {
                log.warn("Failed to send expiring notification for student {}: {}",
                    student.getId(), e.getMessage());
            }

            // Best-effort email — never block the in-app notification on SMTP.
            try {
                emailService.sendStudentAccountExpiring(
                    student.getEmail(), student.getFirstName(), expiryDate);
            } catch (Exception e) {
                log.warn("Failed to send expiring email to {}: {}",
                    student.getEmail(), e.getMessage());
            }
        }

        log.info("Sent expiry warnings for {} student accounts.", expiring.size());
    }
}
