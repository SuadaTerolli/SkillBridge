package com.skillbridge.service;

/**
 * Service for sending transactional emails via SMTP.
 *
 * All methods are fire-and-forget (async). If sending fails, it is logged but not thrown.
 * Email sending can be completely disabled by setting app.email.enabled=false in properties.
 *
 * Email types:
 *   sendAccountApproved   — to student when admin approves their account
 *   sendAccountRejected   — to student when admin rejects their account
 *   sendPaymentSuccess    — to business/other_user after successful payment
 *   sendWelcome           — generic welcome after account creation
 */
public interface EmailService {

    /**
     * Sends "Your account has been approved" email to a student.
     * @param toEmail  student's email address
     * @param firstName student's first name (used in greeting)
     */
    void sendAccountApproved(String toEmail, String firstName);

    /**
     * Sends "Your account has been rejected" email to a student.
     * @param toEmail  student's email address
     * @param firstName student's first name
     * @param reason   optional rejection reason provided by admin
     */
    void sendAccountRejected(String toEmail, String firstName, String reason);

    /**
     * Sends payment confirmation email to a business or other_user.
     * @param toEmail   recipient email
     * @param firstName recipient's first name (or business name)
     * @param planType  "MONTHLY" or "ANNUAL"
     * @param amount    amount charged (e.g., "6.99")
     */
    void sendPaymentSuccess(String toEmail, String firstName, String planType, String amount);

    /**
     * Sends a generic welcome email after account creation.
     * @param toEmail   recipient email
     * @param firstName first name (or business name)
     * @param userType  "student", "business", or "other_user"
     */
    void sendWelcome(String toEmail, String firstName, String userType);

    /**
     * Sends the verification email for the new pay-first signup flow. The
     * link goes to the frontend's /email/confirm?token=... page; clicking it
     * marks the pending_signups row as confirmed and routes the user.
     *
     * @param toEmail   recipient email
     * @param firstName user's first name (or business name) for greeting
     * @param userType  "STUDENT", "BUSINESS", or "OTHER_USER" — used to
     *                  tailor the body ("you'll wait for admin approval"
     *                  vs "you'll be asked to pay")
     * @param confirmUrl full URL to the frontend confirmation page,
     *                   e.g. https://skillbridge.app/email/confirm?token=abc
     */
    void sendSignupConfirmation(String toEmail, String firstName, String userType, String confirmUrl);

    /**
     * Sends a password-reset email via our own SMTP. The link comes from
     * Supabase's admin API ("generate_link" with type=recovery). Clicking it
     * opens the recovery flow on the frontend.
     *
     * @param toEmail   recipient (the user's plain inbox email)
     * @param resetUrl  Supabase recovery action link
     */
    void sendPasswordReset(String toEmail, String resetUrl);

    /**
     * Sends the "your student account has expired" email. Fired the day the
     * account's {@code accountExpiresAt} passes, by
     * {@link com.skillbridge.scheduler.SubscriptionExpiryScheduler#deactivateExpiredStudents()}.
     *
     * <p>The body should tell the student:
     * <ul>
     *   <li>that their free student year is over,</li>
     *   <li>that their account is now inactive (only profile + renewal are usable),</li>
     *   <li>how to renew (submit a fresh student card from the profile page),</li>
     *   <li>or that they can upgrade to a paid Other-User account.</li>
     * </ul>
     *
     * @param toEmail   recipient (the student's email)
     * @param firstName student's first name for the greeting
     */
    void sendStudentAccountExpired(String toEmail, String firstName);

    /**
     * Sends the "your student year is ending soon" warning email. Fired
     * once per qualifying student inside the 30-day window before their
     * {@code accountExpiresAt}, by
     * {@link com.skillbridge.scheduler.SubscriptionExpiryScheduler#checkExpiringStudentAccounts()}.
     *
     * <p>Same gold "What you can do" callout as
     * {@link #sendStudentAccountExpired} — the difference is tone (the
     * year is still active here, the student just has time to plan) and
     * the displayed expiry date so the user knows exactly when access
     * will be paused.
     *
     * @param toEmail    recipient (the student's email)
     * @param firstName  student's first name for the greeting
     * @param expiryDate formatted human-readable expiry date,
     *                   e.g. "12 Jun 2026"
     */
    void sendStudentAccountExpiring(String toEmail, String firstName, String expiryDate);

    /**
     * Sends the "your payment didn't go through" email. Fired when a
     * PayPal capture / verification fails during signup, or when the
     * PayPal webhook reports a renewal billing failure.
     *
     * @param toEmail   recipient
     * @param firstName recipient's first name (or business name)
     * @param reason    short human-readable reason, e.g. "Card declined"
     *                  — falls back to a generic line when blank/null
     */
    void sendPaymentFailed(String toEmail, String firstName, String reason);

    /**
     * Sends the "your subscription has been cancelled" email. Fired when
     * the user cancels via {@code DELETE /api/subscriptions/me} OR when
     * the PayPal webhook delivers a {@code BILLING.SUBSCRIPTION.CANCELLED}
     * event from PayPal's side. The body reminds the user they keep
     * access until {@code endsAt}.
     *
     * @param toEmail   recipient
     * @param firstName recipient's first name (or business name)
     * @param endsAt    formatted final-access date, e.g. "12 Jun 2026"
     */
    void sendSubscriptionCancelled(String toEmail, String firstName, String endsAt);

    /**
     * Sends the "your subscription has expired" email. Fired by
     * {@link com.skillbridge.scheduler.SubscriptionExpiryScheduler#deactivateExpiredSubscriptions()}
     * the day a business / other-user subscription period ends and the
     * account is flipped to inactive.
     *
     * @param toEmail   recipient
     * @param firstName recipient's first name (or business name)
     */
    void sendSubscriptionExpired(String toEmail, String firstName);
}
