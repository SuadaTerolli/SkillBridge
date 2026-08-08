package com.skillbridge.service.impl;

import com.skillbridge.service.EmailService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;

/**
 * Sends transactional HTML emails via Spring Mail (SMTP).
 *
 * All methods are @Async — they run in a separate thread so the HTTP response
 * is not blocked waiting for the SMTP server.
 *
 * If app.email.enabled=false, all methods return immediately without sending.
 * This is useful during development when you don't have SMTP credentials.
 *
 * If JavaMailSender is not available (e.g., spring.mail.username is blank),
 * Spring Boot auto-configuration may not create the bean. We inject it as
 * Optional-style via required=false to avoid startup failures.
 */
@Service
public class EmailServiceImpl implements EmailService {

    private static final Logger logger = LoggerFactory.getLogger(EmailServiceImpl.class);

    private final JavaMailSender mailSender;

    @Value("${app.email.enabled:false}")
    private boolean emailEnabled;

    // Default lines up with application.properties (8081 — Expo's default
    // port). If `localhost` survives to production, email links only work
    // on the host machine and silently break on phones. Override with
    // FRONTEND_URL=<LAN IP for dev | real domain for prod>.
    @Value("${app.frontend-url:http://localhost:8081}")
    private String frontendUrl;

    @Value("${app.name:SkillBridge}")
    private String appName;

    @Value("${spring.mail.from:noreply@skillbridge.com}")
    private String fromEmail;

    public EmailServiceImpl(JavaMailSender mailSender) {
        this.mailSender = mailSender;
    }

    @Override
    @Async
    public void sendAccountApproved(String toEmail, String firstName) {
        if (!emailEnabled) {
            logger.warn("Email disabled — would have sent approval email to {}", toEmail);
            return;
        }
        String subject = "Your " + appName + " account is approved";
        String html = buildHtml(
            "Account approved",
            "Hi " + firstName + ",",
            "Your <strong>" + appName + "</strong> student account has been reviewed and "
                + "approved. You can now sign in and start exploring opportunities, "
                + "applying to internships, and building your profile.",
            "Tap the button below to confirm your approval and head to the app — "
                + "your account is ready and waiting.",
            frontendUrl + "/email/account-approved",
            "Open SkillBridge"
        );
        send(toEmail, subject, html);
    }

    @Override
    @Async
    public void sendAccountRejected(String toEmail, String firstName, String reason) {
        if (!emailEnabled) {
            logger.warn("Email disabled — would have sent rejection email to {}", toEmail);
            return;
        }
        String subject = "Your " + appName + " account application";
        // Reason block — only rendered when the admin actually wrote one,
        // styled as a soft warning callout so it reads as helpful context
        // instead of a punitive headline.
        String reasonText = (reason != null && !reason.isBlank())
            ? "<div style=\"margin:14px 0 0;padding:12px 14px;background:#FFF1F2;border-left:3px solid #F43F5E;border-radius:6px;\">"
              + "<span style=\"color:#9F1239;font-size:12px;font-weight:900;text-transform:uppercase;letter-spacing:0.4px;\">Reason</span>"
              + "<p style=\"margin:4px 0 0;color:#7F1D1D;font-size:14px;line-height:20px;\">" + reason + "</p>"
              + "</div>"
            : "";
        String body = "Thanks for your interest in <strong>" + appName + "</strong>. "
            + "After reviewing your application, our team wasn't able to approve "
            + "your student account at this time." + reasonText;
        String html = buildHtml(
            "Account not approved",
            "Hi " + firstName + ",",
            body,
            "You're welcome to update your details and re-apply. "
                + "Tap below to see what we'd love to learn more about.",
            frontendUrl + "/email/account-not-approved",
            "See the details"
        );
        send(toEmail, subject, html);
    }

    @Override
    @Async
    public void sendStudentAccountExpiring(String toEmail, String firstName, String expiryDate) {
        if (!emailEnabled) {
            logger.warn("Email disabled — would have sent student-expiring email to {}", toEmail);
            return;
        }
        String subject = "Heads up — your " + appName + " student year ends soon";
        // Same gold "What you can do" callout used in the expired email,
        // so the two messages read as the same family. The expiry date
        // is highlighted at the top of the callout so the user can plan
        // without having to dig back into the app.
        String optionsBlock =
            "<div style=\"margin:18px 0 0;padding:14px 16px;background:#FFF6E0;"
                + "border-left:3px solid #E9C77F;border-radius:8px;\">"
                + "<div style=\"font-weight:900;color:#7A4500;font-size:13px;"
                + "letter-spacing:0.4px;text-transform:uppercase;margin-bottom:6px;\">"
                + "Ends on " + expiryDate + "</div>"
                + "<div style=\"color:#5B3700;font-size:14px;line-height:21px;\">"
                + "<strong>Still studying?</strong> Re-submit your student card from "
                + "your profile before the date above and an admin will extend "
                + "your free year."
                + "<br/><br/>"
                + "<strong>Graduated?</strong> Convert your account to a paid "
                + "Other-User account and keep applying to jobs as a skilled "
                + "professional."
                + "</div>"
                + "</div>";
        String html = buildHtml(
            "Your student year is ending soon",
            "Hi " + firstName + ",",
            "Just a quick reminder — your <strong>" + appName + "</strong> student "
                + "account is set to end soon. You still have full access right now, "
                + "so it's the best time to plan what comes next."
                + optionsBlock,
            "Tap the button below to open your profile and either renew with a "
                + "fresh student card, or start the upgrade — both take a minute.",
            frontendUrl + "/student/profile",
            "Open my profile"
        );
        send(toEmail, subject, html);
    }

    @Override
    @Async
    public void sendStudentAccountExpired(String toEmail, String firstName) {
        if (!emailEnabled) {
            logger.warn("Email disabled — would have sent student-expired email to {}", toEmail);
            return;
        }
        String subject = "Your " + appName + " student year has ended";
        // Gold-accented callout listing the two options the student can
        // take from inside the app. Matches the renewal section on the
        // student profile page so the email and the UI agree on what
        // "renew" means.
        String optionsBlock =
            "<div style=\"margin:18px 0 0;padding:14px 16px;background:#FFF6E0;"
                + "border-left:3px solid #E9C77F;border-radius:8px;\">"
                + "<div style=\"font-weight:900;color:#7A4500;font-size:13px;"
                + "letter-spacing:0.4px;text-transform:uppercase;margin-bottom:6px;\">"
                + "What you can do</div>"
                + "<div style=\"color:#5B3700;font-size:14px;line-height:21px;\">"
                + "<strong>Still studying?</strong> Re-submit your student card from "
                + "your profile. An admin will review it and extend your free year."
                + "<br/><br/>"
                + "<strong>Graduated?</strong> Convert your account to a paid "
                + "Other-User account and keep applying to jobs as a skilled "
                + "professional."
                + "</div>"
                + "</div>";
        String html = buildHtml(
            "Your student year has ended",
            "Hi " + firstName + ",",
            "Thanks for being part of <strong>" + appName + "</strong> this year. "
                + "Your student account just reached its end-of-year date, so it's "
                + "now in <em>read-only</em> mode — you can open your profile and "
                + "update your details, but applying to jobs and other features are "
                + "paused until you renew."
                + optionsBlock,
            "Tap the button below to head to your profile and start the renewal "
                + "(or upgrade) — it only takes a minute.",
            frontendUrl + "/student/profile",
            "Open my profile"
        );
        send(toEmail, subject, html);
    }

    @Override
    @Async
    public void sendPaymentSuccess(String toEmail, String firstName, String planType, String amount) {
        if (!emailEnabled) return;
        String planLabel = "ANNUAL".equalsIgnoreCase(planType) ? "Annual" : "Monthly";
        String subject = "Payment confirmed — " + appName + " " + planLabel + " plan";
        String html = buildHtml(
            "Payment confirmed",
            "Hi " + firstName + ",",
            "Thanks — your <strong>" + planLabel + " plan</strong> payment of "
                + "<strong>€" + amount + "</strong> has been received and your "
                + appName + " account is now fully active. A receipt from PayPal "
                + "is on its way separately.",
            "Sign in to finish your profile, post your first job, or start "
                + "discovering candidates right away.",
            // The frontend has no `/login` route — sign-in lives at
            // `/auth/sign-in`. The old `/login` link 404'd in users' emails.
            frontendUrl + "/auth/sign-in",
            "Open SkillBridge"
        );
        send(toEmail, subject, html);
    }

    @Override
    // Deliberately NOT @Async (unlike the other emails in this class). The
    // signup-start controller needs to know whether the confirmation
    // link actually went out so it can surface "emailSent: false" in its
    // JSON response and the frontend can tell the user to try again /
    // contact support. Async fire-and-forget here meant SMTP failures
    // (Gmail rate-limit, wrong app password, blocked sender) silently
    // disappeared and the user assumed the email was sent. Sync send adds
    // ~500 ms-2 s to the /signup/start response, which is acceptable —
    // the user is already on a loading state waiting for the navigation.
    public void sendSignupConfirmation(String toEmail, String firstName, String userType, String confirmUrl) {
        if (!emailEnabled) {
            logger.warn("Email disabled — would have sent signup confirmation to {} with link {}",
                toEmail, confirmUrl);
            // Surface to the caller so it can mark emailSent=false rather
            // than pretending the email went out.
            throw new IllegalStateException("Email sending is disabled (app.email.enabled=false)");
        }
        String typeLabel;
        String afterClickLine;
        switch (userType == null ? "" : userType.toUpperCase()) {
            case "STUDENT" -> {
                typeLabel = "Student";
                afterClickLine = "After confirming, your account will go to admin review. " +
                    "You'll get another email when it's approved — only then can you sign in.";
            }
            case "BUSINESS" -> {
                typeLabel = "Business";
                afterClickLine = "After confirming, you'll be taken to the payment page. " +
                    "Your account is created only after PayPal confirms your subscription.";
            }
            default -> {
                typeLabel = "Professional";
                afterClickLine = "After confirming, you'll be taken to the payment page. " +
                    "Your account is created only after PayPal confirms your subscription.";
            }
        }
        String subject = "Confirm your " + appName + " " + typeLabel + " sign-up";
        String html = buildHtml(
            "Confirm your email",
            "Hi " + firstName + ",",
            "Welcome to <strong>" + appName + "</strong>. You're one tap away from "
                + "finishing your " + typeLabel.toLowerCase() + " sign-up — we just "
                + "need to confirm this email belongs to you.",
            afterClickLine,
            confirmUrl,
            "Confirm my email"
        );
        send(toEmail, subject, html);
    }

    @Override
    @Async
    public void sendPasswordReset(String toEmail, String resetUrl) {
        if (!emailEnabled) {
            logger.warn("Email disabled — would have sent password-reset to {} with link {}",
                toEmail, resetUrl);
            return;
        }
        String subject = "Reset your " + appName + " password";
        String html = buildHtml(
            "Reset your password",
            "Hi,",
            "We received a request to reset the password on your "
                + "<strong>" + appName + "</strong> account. Use the button below to "
                + "choose a new one — the link is good for the next hour.",
            "Didn't request this? Just ignore this email — your password stays "
                + "the same and no one can sign in without it.",
            resetUrl,
            "Choose a new password"
        );
        send(toEmail, subject, html);
    }

    @Override
    @Async
    public void sendWelcome(String toEmail, String firstName, String userType) {
        if (!emailEnabled) return;
        String typeLabel = switch (userType.toLowerCase()) {
            case "student" -> "Student";
            case "business" -> "Business";
            default -> "Professional";
        };
        String subject = "Welcome to " + appName;
        String html = buildHtml(
            "Welcome aboard",
            "Hi " + firstName + ",",
            "Your <strong>" + typeLabel + "</strong> account on <strong>" + appName
                + "</strong> is ready. We built this place to make the path between "
                + "students, skilled people and businesses feel personal — and we're "
                + "really glad you're here.",
            userType.equalsIgnoreCase("student")
                ? "Your profile is now under admin review. We'll email you the "
                  + "moment it's approved — usually within a day."
                : "Take a minute to finish your profile and you'll be ready to "
                  + "post jobs, browse candidates, and grow from there.",
            frontendUrl,
            "Open " + appName
        );
        send(toEmail, subject, html);
    }

    @Override
    @Async
    public void sendPaymentFailed(String toEmail, String firstName, String reason) {
        if (!emailEnabled) {
            logger.warn("Email disabled — would have sent payment-failed email to {}", toEmail);
            return;
        }
        String subject = "We couldn't process your " + appName + " payment";
        // Red-tinted "what happened" block — same shape as the
        // rejection-reason callout used in sendAccountRejected.
        String reasonText = (reason != null && !reason.isBlank())
            ? "<div style=\"margin:14px 0 0;padding:12px 14px;background:#FFF1F2;"
              + "border-left:3px solid #F43F5E;border-radius:6px;\">"
              + "<strong style=\"color:#9F1239;\">What happened:</strong> "
              + reason + "</div>"
            : "";
        String html = buildHtml(
            "Payment didn't go through",
            "Hi " + firstName + ",",
            "We tried to process your <strong>" + appName + "</strong> payment "
                + "and it didn't complete." + reasonText,
            "No charge was made. Tap the button below to try again, or contact "
                + "support if you keep seeing this — we're happy to help.",
            frontendUrl + "/choose-plan",
            "Try again"
        );
        send(toEmail, subject, html);
    }

    @Override
    @Async
    public void sendSubscriptionCancelled(String toEmail, String firstName, String endsAt) {
        if (!emailEnabled) {
            logger.warn("Email disabled — would have sent subscription-cancelled email to {}", toEmail);
            return;
        }
        String subject = "Your " + appName + " subscription is cancelled";
        // Calm amber "until X" callout so the user knows access doesn't
        // disappear immediately — they keep using the app through endsAt.
        String untilBlock =
            "<div style=\"margin:14px 0 0;padding:12px 14px;background:#FFF6E0;"
                + "border-left:3px solid #E9C77F;border-radius:6px;color:#5B3700;\">"
                + "You keep full access until <strong>" + endsAt + "</strong>. "
                + "After that the account moves into read-only mode."
                + "</div>";
        String html = buildHtml(
            "Subscription cancelled",
            "Hi " + firstName + ",",
            "We've cancelled your <strong>" + appName + "</strong> subscription "
                + "as requested. Thanks for being with us — we'll be glad to "
                + "have you back any time." + untilBlock,
            "Changed your mind? You can re-subscribe in one tap before the "
                + "date above and nothing changes.",
            frontendUrl + "/choose-plan",
            "Re-subscribe"
        );
        send(toEmail, subject, html);
    }

    @Override
    @Async
    public void sendSubscriptionExpired(String toEmail, String firstName) {
        if (!emailEnabled) {
            logger.warn("Email disabled — would have sent subscription-expired email to {}", toEmail);
            return;
        }
        String subject = "Your " + appName + " subscription has expired";
        String html = buildHtml(
            "Subscription expired",
            "Hi " + firstName + ",",
            "Your <strong>" + appName + "</strong> subscription ended and the "
                + "account is now in <em>read-only</em> mode — you can sign in "
                + "and see your profile, but posting jobs / contacting workers "
                + "(or the other paid features) are paused until you renew.",
            "Tap the button below to pick a fresh plan — monthly or annual — "
                + "and you're back to full access in a minute.",
            frontendUrl + "/choose-plan",
            "Renew now"
        );
        send(toEmail, subject, html);
    }

    // ── Helpers ────────────────────────────────────────────────────────────────

    private void send(String toEmail, String subject, String htmlBody) {
        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, true, "UTF-8");
            helper.setFrom(fromEmail, appName);
            helper.setTo(toEmail);
            helper.setSubject(subject);
            helper.setText(htmlBody, true);
            mailSender.send(message);
            logger.info("✅ Email accepted by SMTP for {}: {}", toEmail, subject);
        } catch (Exception e) {
            // Log the full chain (cause and message) so deliverability issues
            // are obvious — Gmail SMTP returns 5xx codes for "mailbox full /
            // domain blocked" etc. and 4xx for "greylisted, retry later".
            logger.error("❌ Failed to send email to {} ({}): {} — root cause: {}",
                toEmail, subject, e.getClass().getSimpleName() + ": " + e.getMessage(),
                rootCauseMessage(e), e);
            // Re-throw as an unchecked exception so synchronous callers
            // (currently only sendSignupConfirmation) can report
            // "emailSent: false" back to the frontend. Asynchronous callers
            // (every other send* method) get the exception on the executor
            // thread where it's already been logged above — no user-facing
            // impact, the failure simply doesn't bubble out of the
            // executor.
            throw new RuntimeException(
                "Email send failed: " + rootCauseMessage(e), e);
        }
    }

    private static String rootCauseMessage(Throwable t) {
        Throwable cur = t;
        while (cur.getCause() != null && cur.getCause() != cur) cur = cur.getCause();
        return cur.getClass().getSimpleName() + ": " + cur.getMessage();
    }

    /**
     * Builds a minimal, production-grade HTML email.
     *
     * Earlier versions of this template included an "SB" monogram and a
     * wordmark above the white card, an eyebrow pill duplicating the
     * title, and a "Button not working? Copy and paste this link"
     * fallback block beneath the CTA. Per user feedback all of that
     * came across as cluttered with mismatched fonts. The template is
     * now intentionally bare:
     *
     *   • White card on a pink page wash — no logo / monogram outside it.
     *   • A single pink h1 (one heading, never duplicated).
     *   • A short greeting + body paragraph.
     *   • A solid brand-pink CTA button (table-wrapped so Outlook
     *     renders the rounded corners + padding correctly).
     *   • A small "you received this because…" disclaimer under the card.
     *
     * No SkillBridge image logo is embedded. Email clients need an
     * absolute, publicly hosted URL for an <img src=…>; the only logo
     * asset in the repo (assets/images/skillbridge-logo-pink.png) is
     * bundled with the Expo client and is NOT served by the backend, so
     * pointing at it would render as a broken image in every inbox.
     * Drop in a real CDN URL via {@code app.brand-logo-url} in
     * application.properties and the {@code logoBlock()} helper below
     * will surface it automatically — until then the email stays clean.
     *
     * All colours and fonts are inline so strict clients (Outlook,
     * Yahoo, Apple Mail dark mode) render the brand correctly. The
     * layout uses tables — the only HTML construct that's reliable
     * across every email client.
     */
    @Value("${app.brand-logo-url:}")
    private String brandLogoUrl;

    /**
     * Optional logo HTML at the top of the card. Renders an &lt;img&gt;
     * when {@code app.brand-logo-url} is configured (a publicly
     * reachable HTTPS URL), or an empty string otherwise — so we never
     * ship a broken image to inboxes.
     */
    private String logoBlock() {
        if (brandLogoUrl == null || brandLogoUrl.isBlank()) return "";
        return """
            <div style="text-align:center;margin-bottom:18px;">
              <img src="%s" alt="%s" width="160" style="max-width:160px;height:auto;display:inline-block;" />
            </div>
            """.formatted(brandLogoUrl, appName);
    }

    private String buildHtml(String title, String greeting, String body, String footer,
                              String buttonUrl, String buttonText) {
        // The `footer` parameter is still passed by every call site
        // (it used to render as a third paragraph). We collapse it into
        // the body paragraph with a soft separator so the email keeps
        // its information density without the visual noise of three
        // stacked paragraphs.
        String secondaryParagraph = (footer == null || footer.isBlank())
            ? ""
            : "<p style=\"margin:0 0 22px;color:#6B7280;font-size:14px;line-height:22px;font-family:'Helvetica Neue','Segoe UI',Arial,sans-serif;\">"
              + footer + "</p>";

        // Redesigned email chrome — same method signature so every
        // caller (sendAccountApproved / sendPaymentSuccess / etc.) keeps
        // working untouched. What changed visually:
        //   • Top sliver replaced with a 56 px branded header band
        //     containing a white "skillbridge" wordmark (no logo asset
        //     needed — pure CSS), with a thin pink-glow underline so the
        //     mark feels finished even without a hosted image.
        //   • Title font moved BACK to Times New Roman per user
        //     preference — the previous sans-serif version rendered as
        //     a monospace/typewriter face on iOS Mail (no Segoe UI on
        //     iPhone, BlinkMacSystemFont resolved oddly), which the
        //     user explicitly disliked. Times is bundled with every
        //     mail client we care about (iOS Mail, Gmail, Outlook,
        //     Apple Mail desktop) so it renders the same everywhere.
        //   • Body wrapped in a soft pink card-within-card so the
        //     content area has visible warmth instead of floating on a
        //     bare white sheet.
        //   • CTA button is now a pill (border-radius:999px) with a soft
        //     pink glow shadow — modern, matches the in-app buttons.
        //   • Card border tint lifted to #FFD8E7, shadow bumped slightly
        //     so the card lifts off the page wash.
        //   • Disclaimer footer reduced in size and given a thin pink
        //     divider so it reads as a footer, not a fifth paragraph.
        // The whole layout still uses tables (the only HTML primitive
        // that survives Outlook/Yahoo/old Apple Mail intact) and every
        // colour/font is inline.
        return """
            <!DOCTYPE html>
            <html>
            <head>
              <meta charset="UTF-8">
              <meta name="viewport" content="width=device-width, initial-scale=1.0">
              <meta name="color-scheme" content="light only">
              <meta name="supported-color-schemes" content="light only">
            </head>
            <body style="margin:0;padding:0;background:#FFF7FB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Arial,sans-serif;color:#100525;-webkit-font-smoothing:antialiased;">
              <table width="100%%" cellpadding="0" cellspacing="0" role="presentation" style="background:#FFF7FB;padding:36px 16px;">
                <tr><td align="center">

                  <!-- CARD — white container holding the whole email. -->
                  <table width="580" cellpadding="0" cellspacing="0" role="presentation" style="max-width:580px;width:100%%;background:#FFFFFF;border-radius:22px;border:1px solid #FFD8E7;overflow:hidden;box-shadow:0 14px 38px rgba(255,10,108,0.14);">

                    <!-- BRANDED HEADER BAND — 56 px solid pink with a
                         centred white "skillbridge" wordmark. CSS-only
                         (no image asset) so it renders identically
                         everywhere, even in clients that block remote
                         images by default. -->
                    <tr><td bgcolor="#FF0A6C" style="background:#FF0A6C;padding:18px 24px;text-align:center;">
                      <table cellpadding="0" cellspacing="0" role="presentation" align="center">
                        <tr>
                          <td style="padding:0 8px;color:#FFFFFF;font-size:22px;line-height:22px;font-weight:900;letter-spacing:0.6px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Arial,sans-serif;">
                            skillbridge
                          </td>
                        </tr>
                      </table>
                    </td></tr>

                    <!-- CONTENT — soft pink card-within-card wraps the
                         body text so it visually warms up against the
                         outer white card. -->
                    <tr><td style="padding:32px 32px 28px;">
                      %s
                      <!-- Title — Times New Roman per user preference.
                           Some mobile mail clients (iOS Mail in
                           particular) strip the `font-family` from
                           <h1> styles and fall back to a generic
                           system serif/monospace, which is exactly
                           what produced the "typewriter" look the
                           user reported. Wrap the text in an inner
                           <font face> AND a nested <span> with an
                           inline font-family so at least one of the
                           three survives whatever the client
                           rewrites. -->
                      <h1 style="margin:0 0 18px;color:#100525;font-size:28px;line-height:34px;font-weight:700;font-family:'Times New Roman',Times,Georgia,serif;letter-spacing:-0.2px;">
                        <font face="'Times New Roman', Times, serif" color="#100525">
                          <span style="font-family:'Times New Roman',Times,Georgia,serif;">%s</span>
                        </font>
                      </h1>

                      <table width="100%%" cellpadding="0" cellspacing="0" role="presentation" style="background:#FFF7FB;border:1px solid #FFE9F2;border-radius:14px;margin:0 0 24px;">
                        <tr><td style="padding:18px 20px;">
                          <p style="margin:0 0 12px;color:#100525;font-size:15px;line-height:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Arial,sans-serif;">%s</p>
                          <p style="margin:0;color:#374151;font-size:14.5px;line-height:23px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Arial,sans-serif;">%s</p>
                        </td></tr>
                      </table>

                      %s

                      <!-- CTA — pill button with soft pink glow.
                           Wrapped in a table so Outlook honours the
                           padding + radius. -->
                      <table cellpadding="0" cellspacing="0" role="presentation" align="center" style="margin:4px auto 0;">
                        <tr><td align="center" bgcolor="#FF0A6C" style="background:#FF0A6C;border-radius:999px;box-shadow:0 8px 18px rgba(255,10,108,0.28);">
                          <a href="%s" style="display:inline-block;padding:14px 34px;color:#FFFFFF;text-decoration:none;font-size:14.5px;font-weight:800;letter-spacing:0.4px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Arial,sans-serif;border-radius:999px;">%s</a>
                        </td></tr>
                      </table>
                    </td></tr>

                  </table>

                  <!-- DISCLAIMER — thin pink divider above so it reads
                       clearly as a footer, not a fifth paragraph. -->
                  <table width="580" cellpadding="0" cellspacing="0" role="presentation" style="max-width:580px;width:100%%;margin-top:18px;">
                    <tr><td align="center" style="border-top:1px solid #FFE9F2;padding:14px 8px 0;">
                      <p style="margin:0;color:#9CA3AF;font-size:11px;line-height:17px;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Arial,sans-serif;">
                        You're receiving this email because you registered on <span style="color:#6B7280;font-weight:700;">%s</span>.<br>
                        If this wasn't you, just ignore this message.
                      </p>
                    </td></tr>
                  </table>

                </td></tr>
              </table>
            </body>
            </html>
            """.formatted(
                logoBlock(),            // optional <img> if brandLogoUrl set, "" otherwise — sits ABOVE the h1 inside the content padding
                title,                  // h1 — sans-serif, 800 weight, tight tracking
                greeting,               // greeting line inside the soft pink card
                body,                   // body line inside the soft pink card
                secondaryParagraph,     // optional footer paragraph between body card and CTA
                buttonUrl,              // CTA href
                buttonText,             // CTA label
                appName                 // disclaimer brand name
            );
    }
}
