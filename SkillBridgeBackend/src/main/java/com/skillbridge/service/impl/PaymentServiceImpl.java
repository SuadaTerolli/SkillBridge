package com.skillbridge.service.impl;

import org.springframework.stereotype.Service;
import lombok.RequiredArgsConstructor;
import com.skillbridge.service.EmailService;
import com.skillbridge.service.PaymentService;
import com.skillbridge.service.NotificationService;
import com.skillbridge.service.PendingRegistrationService;
import com.skillbridge.service.SupabaseAdminService;
import com.skillbridge.repository.PaymentRepository;
import com.skillbridge.repository.PendingSignupRepository;
import com.skillbridge.repository.ProfileVisibilityRepository;
import com.skillbridge.repository.SubscriptionRepository;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.skillbridge.model.PendingSignup;
import com.skillbridge.model.ProfileVisibility;
import com.skillbridge.dto.request.ConfirmPaymentRequest;
import com.skillbridge.dto.response.SubscriptionResponse;
import com.skillbridge.model.Business;
import com.skillbridge.model.OtherUser;
import com.skillbridge.model.PaymentProvider;
import com.skillbridge.model.PaymentStatus;
import com.skillbridge.model.PlanType;
import com.skillbridge.model.Subscription;
import com.skillbridge.model.SubscriptionStatus;
import com.skillbridge.model.UserType;
import com.skillbridge.exception.BadRequestException;
import com.skillbridge.exception.NotFoundException;
import com.paypal.api.payments.Amount;
import com.paypal.api.payments.Links;
import com.paypal.api.payments.Payer;
import com.paypal.api.payments.RedirectUrls;
import com.paypal.api.payments.Transaction;
import com.paypal.base.rest.APIContext;
import com.paypal.base.rest.PayPalRESTException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class PaymentServiceImpl implements PaymentService {

    private static final Logger logger = LoggerFactory.getLogger(PaymentServiceImpl.class);

    private final PaymentRepository paymentRepository;
    private final SubscriptionRepository subscriptionRepository;
    private final BusinessRepository businessRepository;
    private final OtherUserRepository otherUserRepository;
    private final NotificationService notificationService;
    private final EmailService emailService;
    private final APIContext apiContext;
    private final PendingRegistrationService pendingRegistrationService;
    private final SupabaseAdminService supabaseAdminService;
    private final PendingSignupRepository pendingSignupRepository;
    private final ProfileVisibilityRepository profileVisibilityRepository;
    private static final ObjectMapper PAYMENT_JSON = new ObjectMapper();

    @Value("${google.play.service-account-path:}")
    private String googlePlayServiceAccountPath;

    @Value("${google.play.package-name:com.skillbridge.app}")
    private String googlePlayPackageName;

    /**
     * Static sticker prices in EUR for every (userType, planType) pair
     * we sell. Previously fetched from a {@code plan_prices} table that
     * an admin could edit live; the user asked us to remove that
     * feature entirely. Now a price change requires a redeploy, which
     * is acceptable for a student-project demo.
     */
    private static final java.util.Map<String, BigDecimal> STATIC_PRICES;
    static {
        java.util.Map<String, BigDecimal> m = new java.util.HashMap<>();
        m.put("OTHER_USER:MONTHLY", new BigDecimal("3.50"));
        m.put("OTHER_USER:ANNUAL",  new BigDecimal("38.50"));
        m.put("BUSINESS:MONTHLY",   new BigDecimal("6.99"));
        m.put("BUSINESS:ANNUAL",    new BigDecimal("76.89"));
        STATIC_PRICES = java.util.Collections.unmodifiableMap(m);
    }

    /**
     * Look up the sticker price for a sellable plan. Returns {@code null}
     * on bad input (instead of throwing) because some call sites use
     * the result to build a custom validation error.
     */
    private BigDecimal priceFor(UserType userType, PlanType planType) {
        if (userType == null || planType == null) return null;
        return STATIC_PRICES.get(userType.name() + ":" + planType.name());
    }

    @Override
    public SubscriptionResponse confirmPayment(ConfirmPaymentRequest request, UUID userId) {
        PaymentProvider provider = PaymentProvider.valueOf(request.getPaymentProvider().toUpperCase());
        PlanType planType = PlanType.valueOf(request.getPlanType().toUpperCase());
        UserType userType = UserType.valueOf(request.getUserType().toUpperCase());

        if (provider == PaymentProvider.PAYPAL) {
            try {
                com.paypal.api.payments.Payment paypalPayment =
                    com.paypal.api.payments.Payment.get(apiContext, request.getProviderTransactionId());
                if (!"approved".equals(paypalPayment.getState())) {
                    throw new BadRequestException("Payment not approved");
                }
            } catch (PayPalRESTException e) {
                throw new BadRequestException("Payment verification failed: " + e.getMessage());
            }
        }
        // GOOGLE_PLAY: trust the frontend — server-side verification is a future task

        BigDecimal amount = priceFor(userType, planType);

        OffsetDateTime now = OffsetDateTime.now();
        OffsetDateTime periodEnd = planType == PlanType.MONTHLY
            ? now.plusMonths(1)
            : now.plusYears(1);

        Subscription subscription = Subscription.builder()
            .userId(userId)
            .userType(userType)
            .planType(planType)
            .amount(amount)
            .currency("EUR")
            .status(SubscriptionStatus.ACTIVE)
            .paymentProvider(provider)
            .providerSubscriptionId(request.getProviderTransactionId())
            .currentPeriodStart(now)
            .currentPeriodEnd(periodEnd)
            .cancelAtPeriodEnd(false)
            .build();
        subscription = subscriptionRepository.save(subscription);

        com.skillbridge.model.Payment payment = com.skillbridge.model.Payment.builder()
            .userId(userId)
            .userType(userType)
            .subscription(subscription)
            .amount(amount)
            .currency("EUR")
            .paymentProvider(provider)
            .providerTransactionId(request.getProviderTransactionId())
            .status(PaymentStatus.COMPLETED)
            .paidAt(now)
            .build();
        paymentRepository.save(payment);

        // Materialise the proper profile row from auth.users.user_metadata if it
        // doesn't exist yet (the user finished /api/auth/finalize and is now
        // paying for the first time). Then flip isActive=true.
        if (userType == UserType.OTHER_USER) {
            OtherUser user = otherUserRepository.findById(userId)
                .orElseGet(() -> pendingRegistrationService.materialiseOtherUser(userId));
            user.setIsActive(true);
            otherUserRepository.save(user);
            // Clear pending markers so /api/auth/me uses the table from now on.
            clearPendingMetadata(userId);
        } else if (userType == UserType.BUSINESS) {
            Business business = businessRepository.findById(userId)
                .orElseGet(() -> pendingRegistrationService.materialiseBusiness(userId));
            business.setIsActive(true);
            businessRepository.save(business);
            clearPendingMetadata(userId);
        }

        notificationService.createDefaultPreferences(userId, userType.name().toLowerCase());

        notificationService.sendNotification(
            userId, request.getUserType(),
            "payment_success", "Payment successful",
            "Your account is now active. Welcome to SkillBridge!",
            "subscription", subscription.getId());

        // Send confirmation email
        String displayName = userType == UserType.BUSINESS
            ? businessRepository.findById(userId).map(b -> b.getBusinessName()).orElse("there")
            : otherUserRepository.findById(userId).map(u -> u.getFirstName()).orElse("there");
        emailService.sendPaymentSuccess(
            userType == UserType.BUSINESS
                ? businessRepository.findById(userId).map(b -> b.getEmail()).orElse("")
                : otherUserRepository.findById(userId).map(u -> u.getEmail()).orElse(""),
            displayName,
            planType.name(),
            amount.toPlainString());

        return SubscriptionResponse.fromEntity(subscription);
    }

    @Override
    public SubscriptionResponse getMySubscription(UUID userId, String userType) {
        Subscription subscription = subscriptionRepository
            .findTopByUserIdAndUserTypeAndStatusOrderByCreatedAtDesc(
                userId, UserType.valueOf(userType.toUpperCase()), SubscriptionStatus.ACTIVE)
            .orElseThrow(() -> new NotFoundException("No active subscription found"));
        return SubscriptionResponse.fromEntity(subscription);
    }

    @Override
    public java.util.Map<String, Object> getProratedPrice(UUID userId, String userType, String newPlanType) {
        UserType uType;
        PlanType newPlan;
        try {
            uType = UserType.valueOf(userType.toUpperCase());
            newPlan = PlanType.valueOf(newPlanType.toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("Invalid userType or planType");
        }

        BigDecimal fullPrice = priceFor(uType, newPlan);
        if (fullPrice == null) {
            throw new BadRequestException("Unknown plan combination");
        }

        // Find the most recent ACTIVE subscription. If none, the prorated
        // amount is just the full price (no credit to apply).
        java.util.Optional<Subscription> activeOpt = subscriptionRepository
            .findTopByUserIdAndUserTypeAndStatusOrderByCreatedAtDesc(
                userId, uType, SubscriptionStatus.ACTIVE);

        OffsetDateTime now = OffsetDateTime.now();
        BigDecimal credit = BigDecimal.ZERO;
        long daysRemaining = 0L;
        String currentPlanName = null;
        OffsetDateTime currentEndsAt = null;

        if (activeOpt.isPresent()) {
            Subscription current = activeOpt.get();
            currentPlanName = current.getPlanType().name();
            currentEndsAt = current.getCurrentPeriodEnd();

            OffsetDateTime start = current.getCurrentPeriodStart() != null
                ? current.getCurrentPeriodStart() : current.getCreatedAt();
            OffsetDateTime end = current.getCurrentPeriodEnd();

            if (start != null && end != null && end.isAfter(now)) {
                long totalDays = Math.max(1L,
                    java.time.Duration.between(start, end).toDays());
                daysRemaining = Math.max(0L,
                    java.time.Duration.between(now, end).toDays());

                BigDecimal currentAmount = current.getAmount() != null
                    ? current.getAmount() : BigDecimal.ZERO;
                // credit = currentPlanPrice * (daysRemaining / totalDays)
                credit = currentAmount
                    .multiply(BigDecimal.valueOf(daysRemaining))
                    .divide(BigDecimal.valueOf(totalDays), 2, java.math.RoundingMode.HALF_UP);
            }
        }

        BigDecimal amountDue = fullPrice.subtract(credit);
        if (amountDue.signum() < 0) amountDue = BigDecimal.ZERO;
        // Round to 2 decimals — PayPal won't accept anything finer than cents.
        amountDue = amountDue.setScale(2, java.math.RoundingMode.HALF_UP);

        java.util.Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("fullPrice", fullPrice);
        out.put("credit", credit);
        out.put("amountDue", amountDue);
        out.put("currency", "EUR");
        out.put("currentPlanType", currentPlanName);
        out.put("currentPlanEndsAt", currentEndsAt);
        out.put("daysRemaining", daysRemaining);
        return out;
    }

    @Override
    public void cancelSubscription(UUID userId, String userType) {
        Subscription subscription = subscriptionRepository
            .findTopByUserIdAndUserTypeAndStatusOrderByCreatedAtDesc(
                userId, UserType.valueOf(userType.toUpperCase()), SubscriptionStatus.ACTIVE)
            .orElseThrow(() -> new NotFoundException("No active subscription found"));

        subscription.setCancelAtPeriodEnd(true);
        subscription.setCancelledAt(OffsetDateTime.now());
        subscriptionRepository.save(subscription);

        String expiryDate = subscription.getCurrentPeriodEnd()
            .format(DateTimeFormatter.ofPattern("dd MMM yyyy"));
        notificationService.sendNotification(
            userId, userType,
            "subscription_cancelled", "Subscription cancelled",
            "Your subscription has been cancelled. You will retain access until " + expiryDate + ".",
            "subscription", subscription.getId());
    }

    // ── PayPal Order Creation ─────────────────────────────────────────────────

    /**
     * Creates a PayPal payment and returns the approval URL.
     *
     * Flow (classic REST API v1):
     *   1. Build a Payment object with amount, currency, payer method = "paypal"
     *   2. Add redirect URLs (return + cancel)
     *   3. Call payment.create(apiContext) — PayPal assigns an ID and approval URL
     *   4. Return the approval URL to the frontend
     *   5. Frontend redirects user to PayPal
     *   6. User approves → PayPal redirects back with ?paymentId=...&PayerID=...
     *   7. Frontend calls POST /api/payments/confirm with the paymentId
     *   8. Backend calls Payment.get() to verify the payment was approved
     */
    @Override
    public Map<String, String> createPaypalOrder(String userType, String planType,
                                                  String returnUrl, String cancelUrl) {
        UserType uType;
        PlanType pType;
        try {
            uType = UserType.valueOf(userType.toUpperCase());
            pType = PlanType.valueOf(planType.toUpperCase());
        } catch (Exception e) {
            throw new BadRequestException("Invalid userType or planType");
        }
        BigDecimal amount = priceFor(uType, pType);
        if (amount == null) {
            throw new BadRequestException("Invalid userType or planType");
        }

        try {
            Amount paypalAmount = new Amount();
            paypalAmount.setCurrency("EUR");
            paypalAmount.setTotal(amount.toPlainString());

            Transaction transaction = new Transaction();
            transaction.setAmount(paypalAmount);
            String planLabel = "ANNUAL".equalsIgnoreCase(planType) ? "Annual" : "Monthly";
            transaction.setDescription("SkillBridge " + planLabel + " Subscription");

            List<Transaction> transactions = new ArrayList<>();
            transactions.add(transaction);

            Payer payer = new Payer();
            payer.setPaymentMethod("paypal");

            RedirectUrls redirectUrls = new RedirectUrls();
            redirectUrls.setReturnUrl(returnUrl);
            redirectUrls.setCancelUrl(cancelUrl);

            com.paypal.api.payments.Payment payment = new com.paypal.api.payments.Payment();
            payment.setIntent("sale");
            payment.setPayer(payer);
            payment.setTransactions(transactions);
            payment.setRedirectUrls(redirectUrls);

            com.paypal.api.payments.Payment createdPayment = payment.create(apiContext);

            String approvalUrl = createdPayment.getLinks().stream()
                .filter(link -> "approval_url".equals(link.getRel()))
                .findFirst()
                .map(Links::getHref)
                .orElseThrow(() -> new BadRequestException("Could not get PayPal approval URL"));

            // Force the PayPal sandbox UI into English. Without this PayPal
            // detects the user's IP / browser locale and shows the page in
            // their language (Albanian, etc.).
            approvalUrl = approvalUrl + (approvalUrl.contains("?") ? "&" : "?")
                + "locale.x=en_US";

            Map<String, String> result = new HashMap<>();
            result.put("paymentId", createdPayment.getId());
            result.put("approvalUrl", approvalUrl);
            return result;

        } catch (PayPalRESTException e) {
            logger.error("PayPal order creation failed: {}", e.getMessage());
            throw new BadRequestException("Failed to create PayPal order: " + e.getMessage());
        }
    }

    // ── Google Play Purchase Verification ────────────────────────────────────

    /**
     * Server-side Google Play purchase token verification — deferred to production.
     *
     * When ready to implement, add these dependencies to pom.xml and replace this stub:
     *   com.google.apis:google-api-services-androidpublisher:v3-rev20240903-2.0.0
     *   com.google.api-client:google-api-client:2.6.0
     *   com.google.auth:google-auth-library-oauth2-http:1.23.0
     *
     * Then use GoogleCredentials + AndroidPublisher to call:
     *   purchases().subscriptions().get(packageName, subscriptionId, purchaseToken)
     * and verify paymentState == 1 (payment received).
     *
     * Until then this always returns true (trusts the Android client).
     * The GOOGLE_PLAY branch in confirmPayment() also trusts the client, so behaviour is consistent.
     */
    /**
     * Strip the pending-registration markers from auth.users.user_metadata once
     * the proper profile row exists. Failures are non-fatal because the next
     * /api/auth/me call falls back to the materialised table anyway.
     */
    private void clearPendingMetadata(UUID userId) {
        try {
            java.util.Map<String, Object> patch = new java.util.HashMap<>();
            patch.put("user_type", null);
            patch.put("registration", null);
            patch.put("finalized_at", null);
            supabaseAdminService.updateUserMetadata(userId, patch);
        } catch (Exception e) {
            logger.warn("Failed to clear pending metadata for {}: {}", userId, e.getMessage());
        }
    }

    @Override
    public boolean verifyGooglePlayPurchase(String packageName, String subscriptionId, String purchaseToken) {
        logger.warn("Google Play server-side verification not yet implemented. " +
                    "Trusting Android client for purchase token: {}", purchaseToken);
        return true;
    }

    /**
     * Pay-first signup completion. Sequence:
     *
     *   1. Verify the PayPal payment is in state="approved".
     *   2. Create the Supabase auth.users entry with the password we stashed
     *      (email_confirm=true so the user can immediately sign in).
     *   3. Materialise the businesses / other_users row using auth.users.id
     *      as the PK. isActive=true from the start because they've paid.
     *   4. Save Subscription + Payment.
     *   5. Send notifications + payment-success email.
     *   6. Delete the pending_signups row.
     *
     *  Throws BadRequestException on any verification failure — the
     *  pending_signups row is left intact so the user can retry.
     */
    @Override
    @org.springframework.transaction.annotation.Transactional
    public Map<String, Object> completePendingSignupPayment(UUID pendingSignupId, String paypalPaymentId) {
        PendingSignup ps = pendingSignupRepository.findById(pendingSignupId)
            .orElseThrow(() -> new BadRequestException(
                "Pending signup not found — it may have already been completed."));

        if (ps.getUserType() != UserType.BUSINESS && ps.getUserType() != UserType.OTHER_USER) {
            throw new BadRequestException("Only business and other_user accounts go through payment.");
        }
        if (Boolean.FALSE.equals(ps.getEmailConfirmed())) {
            throw new BadRequestException("Email not confirmed yet.");
        }
        if (ps.getPlanType() == null) {
            throw new BadRequestException("No plan selected — call /api/signup/paypal/create-order first.");
        }

        // Idempotency: if the row is already marked paymentVerified=true, the
        // account has already been created on a previous call. Return the same
        // success shape instead of re-running the materialisation.
        if (Boolean.TRUE.equals(ps.getPaymentVerified())) {
            Map<String, Object> result = new HashMap<>();
            result.put("ok", true);
            result.put("email", ps.getEmail());
            result.put("userType", ps.getUserType().name());
            result.put("alreadyCompleted", true);
            return result;
        }

        // ── 1) Verify with PayPal ────────────────────────────────────────
        try {
            com.paypal.api.payments.Payment paypalPayment =
                com.paypal.api.payments.Payment.get(apiContext, paypalPaymentId);
            String state = paypalPayment.getState();
            if (!"approved".equals(state) && !"created".equals(state)) {
                throw new BadRequestException("PayPal reports payment state = " + state);
            }
        } catch (PayPalRESTException e) {
            throw new BadRequestException("PayPal verification failed: " + e.getMessage());
        }

        return finalisePendingSignup(ps, PaymentProvider.PAYPAL, paypalPaymentId,
            PlanType.valueOf(ps.getPlanType().toUpperCase()));
    }

    /**
     * Mobile-only "skip the actual charge" path. Used for Apple Pay / Google
     * Pay flows in dev where we don't want to wire up real billing yet — the
     * subscription is recorded with a fake provider id so the account is
     * created and the user can keep going.
     */
    @Override
    @org.springframework.transaction.annotation.Transactional
    public Map<String, Object> completePendingSignupSkipPayment(UUID pendingSignupId,
                                                                  String providerLabel,
                                                                  String planTypeStr) {
        PendingSignup ps = pendingSignupRepository.findById(pendingSignupId)
            .orElseThrow(() -> new BadRequestException(
                "Pending signup not found — it may have already been completed."));
        if (ps.getUserType() != UserType.BUSINESS && ps.getUserType() != UserType.OTHER_USER) {
            throw new BadRequestException("Only business and other_user accounts go through payment.");
        }
        if (Boolean.FALSE.equals(ps.getEmailConfirmed())) {
            throw new BadRequestException("Email not confirmed yet.");
        }
        // The mobile flow lets the user pick a plan inline, so it can pass
        // planType in the request body — fall back to whatever the pending
        // row already has if the request didn't include one.
        PlanType planType;
        try {
            planType = PlanType.valueOf(
                (planTypeStr != null ? planTypeStr : ps.getPlanType()).toUpperCase());
        } catch (Exception e) {
            throw new BadRequestException("planType must be MONTHLY or ANNUAL");
        }
        // Provider id has to be unique across attempts so we don't collide if
        // the user hits the button twice.
        String fakeProviderId = (providerLabel == null ? "mobile_dev" : providerLabel)
            + "_" + UUID.randomUUID();
        return finalisePendingSignup(ps, PaymentProvider.GOOGLE_PLAY, fakeProviderId, planType);
    }

    /**
     * Shared implementation: create the Supabase auth user, materialise the
     * profile row, record Subscription + Payment, send notifications, delete
     * the pending_signups row. Called from both the PayPal path (after
     * verification) and the mobile skip-payment path.
     *
     * Idempotency: every step is safe to call twice. If the auth user, profile
     * row, subscription, or payment record already exists for this signup, we
     * skip recreating it and treat that as success. This protects against:
     *   • React StrictMode running useEffect twice in dev mode
     *   • The user reloading /payment?paypal=success&… in the address bar
     *   • A network glitch that times out the first call but the backend
     *     actually committed
     */
    private Map<String, Object> finalisePendingSignup(PendingSignup ps,
                                                       PaymentProvider provider,
                                                       String providerTransactionId,
                                                       PlanType planType) {
        UserType userType = ps.getUserType();
        BigDecimal amount = priceFor(userType, planType);
        if (amount == null) {
            throw new BadRequestException("Unknown price for " + userType + " " + planType);
        }

        // ── 2) Find or create the Supabase auth.users entry ──────────────
        // Email uniqueness is now enforced at /api/signup/start, so we use
        // the email as-is (no +business / +other_user alias). Auth users are
        // unique by email.
        String email = ps.getEmail();
        Map<String, Object> meta = new HashMap<>();
        meta.put("user_type", userType.name().toLowerCase());

        UUID authUserId;
        // Track whether THIS call created a fresh auth.users row. If anything
        // later in this transaction rolls back, we delete the auth user too —
        // otherwise we orphan a Supabase auth row (Supabase doesn't share
        // our @Transactional, so its INSERT is not part of the rollback).
        final boolean[] freshlyCreatedAuthUser = { false };
        UUID existing = supabaseAdminService.findAuthUserIdByEmail(email);
        if (existing != null) {
            // Auth user already exists — must be a retry. Reset the password
            // to whatever they entered most recently so they can sign in.
            supabaseAdminService.setAuthUserPassword(existing, ps.getPassword());
            authUserId = existing;
        } else {
            try {
                authUserId = supabaseAdminService.createAuthUser(email, ps.getPassword(), meta);
                freshlyCreatedAuthUser[0] = true;
            } catch (Exception e) {
                // Most common reason: Supabase rejects the email domain
                // (disposable provider, banned, malformed). The /signup/start
                // disposable filter catches the obvious ones, but Supabase has
                // its own internal blocklist that can change. Surface a clean
                // message to the user instead of letting the transaction
                // rollback opaquely.
                String reason = e.getMessage() == null ? "" : e.getMessage().toLowerCase();
                String hint;
                if (reason.contains("invalid") || reason.contains("disposable")
                    || reason.contains("not allowed") || reason.contains("403")
                    || reason.contains("422")) {
                    hint = "Your email address was rejected by our auth provider — " +
                           "this usually means it's flagged as a disposable / throwaway " +
                           "domain. Please contact support so we can refund your payment " +
                           "and you can re-register with a real personal or work email.";
                } else {
                    hint = "We couldn't create your account: " + e.getMessage() +
                           ". Please contact support — your payment was received.";
                }
                throw new BadRequestException(hint);
            }
        }

        // Register a rollback hook NOW, before any further DB work that could
        // throw. If the transaction rolls back for any reason — NOT NULL
        // constraint violation when materialising the profile row, FK
        // mismatch, anything — we delete the auth.users row we just created
        // so we don't leave it orphaned. (If we reused an existing auth
        // user, leave it alone — it belonged to the user before this call.)
        final UUID createdAuthUserId = authUserId;
        if (freshlyCreatedAuthUser[0] && TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status == STATUS_ROLLED_BACK) {
                        try {
                            supabaseAdminService.deleteAuthUser(createdAuthUserId);
                            logger.warn(
                                "Pending signup transaction rolled back; deleted orphan " +
                                "auth.users row id={}", createdAuthUserId);
                        } catch (Exception ex) {
                            logger.error(
                                "Pending signup rolled back but auth.users id={} could " +
                                "NOT be deleted ({}). Manual cleanup may be required.",
                                createdAuthUserId, ex.getMessage());
                        }
                    }
                }
            });
        }

        // ── 3) Materialise the profile row (idempotent — skip if exists) ──
        Map<String, Object> reg = parseJson(ps.getRegistrationJson());
        OffsetDateTime now = OffsetDateTime.now();

        if (userType == UserType.BUSINESS) {
            // If the profile already exists for THIS auth user, just make sure
            // it's flagged active. Don't throw — a retried call must succeed.
            Business business = businessRepository.findById(authUserId).orElse(null);
            if (business == null) {
                business = Business.builder()
                    .id(authUserId)
                    .email(ps.getEmail()) // store unaliased email in our table
                    .authProvider(com.skillbridge.model.AuthProvider.EMAIL)
                    .businessName(str(reg.get("businessName"), ""))
                    .contactPersonName(str(reg.get("contactPersonName"), null))
                    .phone(str(reg.get("phone"), null))
                    .logoUrl(str(reg.get("logoUrl"), null))
                    .description(str(reg.get("description"), null))
                    .industry(str(reg.get("industry"), null))
                    .websiteUrl(str(reg.get("websiteUrl"), null))
                    .contactEmail(str(reg.get("contactEmail"), ps.getEmail()))
                    .businessCity(str(reg.get("businessCity"), ""))
                    .businessCountry(str(reg.get("businessCountry"), ""))
                    .address(str(reg.get("businessAddress"), ""))
                    .postalCode(str(reg.get("postalCode"), ""))
                    .latitude(decimal(reg.get("latitude")))
                    .longitude(decimal(reg.get("longitude")))
                    .taxId(str(reg.get("taxId"), null))
                    .companySize(companySize(reg.get("companySize")))
                    .foundedYear(shortVal(reg.get("foundedYear")))
                    .isActive(true)        // they've paid
                    .build();
            } else {
                business.setIsActive(true);
            }
            businessRepository.save(business);
        } else {
            OtherUser user = otherUserRepository.findById(authUserId).orElse(null);
            if (user == null) {
                user = OtherUser.builder()
                    .id(authUserId)
                    .email(ps.getEmail())
                    .authProvider(com.skillbridge.model.AuthProvider.EMAIL)
                    .firstName(str(reg.get("firstName"), ""))
                    .lastName(str(reg.get("lastName"), ""))
                    .phone(str(reg.get("phone"), null))
                    .dateOfBirth(date(reg.get("dateOfBirth")))
                    .gender(gender(reg.get("gender")))
                    .city(str(reg.get("city"), ""))
                    .country(str(reg.get("country"), ""))
                    .address(str(reg.get("address"), ""))
                    .postalCode(str(reg.get("postalCode"), ""))
                    .bio(str(reg.get("bio"), null))
                    .occupation(str(reg.get("occupation"), ""))
                    .workExperienceYears(shortVal(reg.get("workExperienceYears")))
                    .avatarUrl(str(reg.get("avatarUrl"), null))
                    .cvUrl(str(reg.get("cvUrl"), null))
                    .isActive(true)
                    .build();
            } else {
                user.setIsActive(true);
            }
            otherUserRepository.save(user);
            // Profile visibility preferences — match what register-user.tsx
            // collects. Skip if a row already exists (retry).
            if (profileVisibilityRepository.findByUserIdAndUserType(authUserId, UserType.OTHER_USER).isEmpty()) {
                ProfileVisibility v = ProfileVisibility.builder()
                    .userId(authUserId)
                    .userType(UserType.OTHER_USER)
                    .hiddenFromGuests(bool(reg.get("hiddenFromGuests")))
                    .hiddenFromStudents(bool(reg.get("hiddenFromStudents")))
                    .hiddenFromOtherUsers(bool(reg.get("hiddenFromOtherUsers")))
                    .build();
                profileVisibilityRepository.save(v);
            }
        }

        // ── 4) Subscription + Payment records (skip if already recorded) ──
        OffsetDateTime periodEnd = planType == PlanType.MONTHLY
            ? now.plusMonths(1)
            : now.plusYears(1);

        Subscription subscription = subscriptionRepository
            .findTopByUserIdAndUserTypeAndStatusOrderByCreatedAtDesc(
                authUserId, userType, SubscriptionStatus.ACTIVE)
            .orElse(null);
        if (subscription == null) {
            subscription = Subscription.builder()
                .userId(authUserId)
                .userType(userType)
                .planType(planType)
                .amount(amount)
                .currency("EUR")
                .status(SubscriptionStatus.ACTIVE)
                .paymentProvider(provider)
                .providerSubscriptionId(providerTransactionId)
                .currentPeriodStart(now)
                .currentPeriodEnd(periodEnd)
                .cancelAtPeriodEnd(false)
                .build();
            subscription = subscriptionRepository.save(subscription);

            com.skillbridge.model.Payment payment = com.skillbridge.model.Payment.builder()
                .userId(authUserId)
                .userType(userType)
                .subscription(subscription)
                .amount(amount)
                .currency("EUR")
                .paymentProvider(provider)
                .providerTransactionId(providerTransactionId)
                .status(PaymentStatus.COMPLETED)
                .paidAt(now)
                .build();
            paymentRepository.save(payment);
        }

        // ── 5) Delete ALL pending rows for this email — pending_signups
        //       is now ONLY used to park signups awaiting either admin
        //       approval (STUDENT) or payment (BUSINESS / OTHER_USER).
        //       Once a paid account is materialised the parking spot is
        //       no longer needed, AND any other pending rows the user
        //       opened with the same email (e.g. they signed up as
        //       STUDENT while a BUSINESS one was sitting unpaid) become
        //       stale duplicates that should be cleaned up — otherwise
        //       the user could click an old confirmation email and
        //       attempt to materialise a second role on the same email,
        //       which would either crash on the auth.users PK or
        //       silently overwrite the freshly-paid account. This is
        //       the LAST DB write inside the transaction; if it
        //       succeeds and the commit goes through, the side-effects
        //       (notifications, email) below run. deleteAllByEmailIgnoreCase
        //       is one indexed bulk JPQL DELETE.
        pendingSignupRepository.deleteAllByEmailIgnoreCase(ps.getEmail());

        // ── 6) Side-effects scheduled to run AFTER commit ────────────────
        //       Notification + email saves used to live inside this @Transactional
        //       method. If any of them tripped a constraint at flush time the
        //       outer transaction was marked rollback-only, the catch in this
        //       method swallowed the error, and Spring then threw
        //       UnexpectedRollbackException at commit — which wiped the
        //       business / other_user row we just inserted. Running them via
        //       a TransactionSynchronization.afterCommit callback means:
        //         • they only fire if the materialisation actually committed,
        //         • a failure in any of them does NOT roll back the user row,
        //         • the user gets the "payment confirmed" email AFTER their
        //           account exists.
        final UUID finalAuthUserId = authUserId;
        final UserType finalUserType = userType;
        final UUID finalSubId = subscription.getId();
        final String finalEmail = ps.getEmail();
        final String finalDisplayName = userType == UserType.BUSINESS
            ? str(reg.get("businessName"), "there")
            : str(reg.get("firstName"), "there");
        final PlanType finalPlanType = planType;
        final BigDecimal finalAmount = amount;
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    runSignupSideEffects(finalAuthUserId, finalUserType, finalSubId,
                        finalEmail, finalDisplayName, finalPlanType, finalAmount);
                }
            });
        } else {
            // No active transaction (defensive — shouldn't happen since this
            // method is called inside @Transactional). Run inline.
            runSignupSideEffects(finalAuthUserId, finalUserType, finalSubId,
                finalEmail, finalDisplayName, finalPlanType, finalAmount);
        }

        Map<String, Object> result = new HashMap<>();
        result.put("ok", true);
        result.put("email", ps.getEmail());
        result.put("userType", userType.name());
        result.put("subscriptionId", subscription.getId());
        return result;
    }

    /**
     * Best-effort side-effects after a successful pay-first signup. Runs
     * outside the materialisation transaction, so failures here do NOT roll
     * back the business / other_user row.
     */
    private void runSignupSideEffects(UUID userId, UserType userType, UUID subscriptionId,
                                       String email, String displayName,
                                       PlanType planType, BigDecimal amount) {
        try {
            notificationService.createDefaultPreferences(userId, userType.name().toLowerCase());
        } catch (Exception e) {
            logger.warn("createDefaultPreferences failed for new account {}: {}", userId, e.getMessage());
        }
        try {
            notificationService.sendNotification(
                userId, userType.name().toLowerCase(),
                "payment_success", "Payment successful",
                "Your account is now active. Welcome to SkillBridge!",
                "subscription", subscriptionId);
        } catch (Exception e) {
            logger.warn("sendNotification failed for new account {}: {}", userId, e.getMessage());
        }
        try {
            emailService.sendPaymentSuccess(email, displayName, planType.name(), amount.toPlainString());
        } catch (Exception e) {
            logger.warn("sendPaymentSuccess email failed for new account {}: {}", userId, e.getMessage());
        }
    }

    private static Map<String, Object> parseJson(String json) {
        if (json == null || json.isBlank()) return new HashMap<>();
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> m = PAYMENT_JSON.readValue(json, Map.class);
            return m == null ? new HashMap<>() : m;
        } catch (Exception e) {
            logger.warn("Could not parse pending registration JSON: {}", e.getMessage());
            return new HashMap<>();
        }
    }

    // ── tiny converters for the Map<String,Object> registration ──────────────

    private static String str(Object o, String fallback) {
        if (o == null) return fallback;
        String s = String.valueOf(o);
        return s.isEmpty() ? fallback : s;
    }

    private static Boolean bool(Object o) {
        if (o == null) return false;
        if (o instanceof Boolean b) return b;
        return Boolean.parseBoolean(String.valueOf(o));
    }

    private static Short shortVal(Object o) {
        if (o == null) return null;
        try {
            return Short.valueOf(String.valueOf(o).split("\\.")[0]);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static java.time.LocalDate date(Object o) {
        if (o == null) return null;
        try { return java.time.LocalDate.parse(String.valueOf(o)); }
        catch (Exception e) { return null; }
    }

    private static BigDecimal decimal(Object o) {
        if (o == null) return null;
        try { return new BigDecimal(String.valueOf(o)); }
        catch (NumberFormatException e) { return null; }
    }

    private static com.skillbridge.model.Gender gender(Object o) {
        if (o == null) return null;
        try { return com.skillbridge.model.Gender.valueOf(String.valueOf(o).toUpperCase()); }
        catch (IllegalArgumentException e) { return null; }
    }

    private static com.skillbridge.model.CompanySize companySize(Object o) {
        if (o == null) return null;
        try { return com.skillbridge.model.CompanySize.valueOf(String.valueOf(o).toUpperCase()); }
        catch (IllegalArgumentException e) { return null; }
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  Auth-user-based pay-first flow (BUSINESS / OTHER_USER only)
    //
    //  These methods replace completePendingSignupPayment for the new flow
    //  where the Supabase auth.users row exists from /signup/start onwards
    //  and the registration data lives in user_metadata. pending_signups is
    //  not involved.
    // ─────────────────────────────────────────────────────────────────────────

    @Override
    @org.springframework.transaction.annotation.Transactional
    public Map<String, Object> completeAuthUserSignupPayment(UUID authUserId, String paypalPaymentId) {
        Map<String, Object> meta = supabaseAdminService.getUserMetadata(authUserId);
        String userTypeStr = String.valueOf(meta.get("user_type"));
        if (userTypeStr == null || userTypeStr.equalsIgnoreCase("null")) {
            throw new BadRequestException(
                "Pending signup not found — your account may already be created. Try signing in.");
        }
        UserType userType;
        try {
            userType = UserType.valueOf(userTypeStr.toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("Unknown user_type in metadata: " + userTypeStr);
        }
        if (userType == UserType.STUDENT) {
            throw new BadRequestException("Students do not pay.");
        }

        @SuppressWarnings("unchecked")
        Map<String, Object> pendingPayment = meta.get("pending_payment") instanceof Map<?, ?>
            ? (Map<String, Object>) meta.get("pending_payment") : null;
        String storedPaymentId = pendingPayment == null ? null
            : String.valueOf(pendingPayment.get("paypalOrderId"));
        String planTypeStr = pendingPayment == null ? null
            : String.valueOf(pendingPayment.get("planType"));
        if (planTypeStr == null || planTypeStr.equalsIgnoreCase("null")) {
            throw new BadRequestException("No plan selected — call /api/signup/paypal/create-order first.");
        }
        PlanType planType;
        try {
            planType = PlanType.valueOf(planTypeStr.toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("planType must be MONTHLY or ANNUAL");
        }

        // Verify with PayPal.
        try {
            com.paypal.api.payments.Payment paypalPayment =
                com.paypal.api.payments.Payment.get(apiContext, paypalPaymentId);
            String state = paypalPayment.getState();
            if (!"approved".equals(state) && !"created".equals(state)) {
                throw new BadRequestException("PayPal reports payment state = " + state);
            }
        } catch (com.paypal.base.rest.PayPalRESTException e) {
            throw new BadRequestException("PayPal verification failed: " + e.getMessage());
        }

        return finaliseAuthUserSignup(authUserId, userType, paypalPaymentId, planType,
            PaymentProvider.PAYPAL);
    }

    @Override
    @org.springframework.transaction.annotation.Transactional
    public Map<String, Object> completeAuthUserSkipPayment(UUID authUserId,
                                                             String providerLabel,
                                                             String planTypeStr) {
        Map<String, Object> meta = supabaseAdminService.getUserMetadata(authUserId);
        String userTypeStr = String.valueOf(meta.get("user_type"));
        UserType userType = UserType.valueOf(userTypeStr.toUpperCase());
        if (userType == UserType.STUDENT) {
            throw new BadRequestException("Students do not pay.");
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> pendingPayment = meta.get("pending_payment") instanceof Map<?, ?>
            ? (Map<String, Object>) meta.get("pending_payment") : null;
        String storedPlan = pendingPayment == null ? null
            : String.valueOf(pendingPayment.get("planType"));
        PlanType planType;
        try {
            planType = PlanType.valueOf(
                (planTypeStr != null ? planTypeStr : storedPlan).toUpperCase());
        } catch (Exception e) {
            throw new BadRequestException("planType must be MONTHLY or ANNUAL");
        }
        String fakeProviderId = (providerLabel == null ? "mobile_dev" : providerLabel)
            + "_" + UUID.randomUUID();
        return finaliseAuthUserSignup(authUserId, userType, fakeProviderId, planType,
            PaymentProvider.GOOGLE_PLAY);
    }

    /**
     * Shared materialisation step for the auth-user-based flow. Idempotent —
     * safe if the user reloads /payment-processing.
     */
    private Map<String, Object> finaliseAuthUserSignup(UUID authUserId,
                                                        UserType userType,
                                                        String providerTransactionId,
                                                        PlanType planType,
                                                        PaymentProvider provider) {
        BigDecimal amount = priceFor(userType, planType);
        if (amount == null) {
            throw new BadRequestException("Unknown price for " + userType + " " + planType);
        }

        // Materialise the profile row using the metadata helpers
        // (idempotent — they short-circuit if a row already exists).
        if (userType == UserType.BUSINESS) {
            com.skillbridge.model.Business b = businessRepository.findById(authUserId)
                .orElseGet(() -> pendingRegistrationService.materialiseBusiness(authUserId));
            b.setIsActive(true);
            businessRepository.save(b);
        } else {
            com.skillbridge.model.OtherUser u = otherUserRepository.findById(authUserId)
                .orElseGet(() -> pendingRegistrationService.materialiseOtherUser(authUserId));
            u.setIsActive(true);
            otherUserRepository.save(u);
        }

        // Subscription + Payment records (skip if already recorded).
        OffsetDateTime now = OffsetDateTime.now();
        OffsetDateTime periodEnd = planType == PlanType.MONTHLY
            ? now.plusMonths(1)
            : now.plusYears(1);

        Subscription subscription = subscriptionRepository
            .findTopByUserIdAndUserTypeAndStatusOrderByCreatedAtDesc(
                authUserId, userType, SubscriptionStatus.ACTIVE)
            .orElse(null);
        if (subscription == null) {
            subscription = Subscription.builder()
                .userId(authUserId)
                .userType(userType)
                .planType(planType)
                .amount(amount)
                .currency("EUR")
                .status(SubscriptionStatus.ACTIVE)
                .paymentProvider(provider)
                .providerSubscriptionId(providerTransactionId)
                .currentPeriodStart(now)
                .currentPeriodEnd(periodEnd)
                .cancelAtPeriodEnd(false)
                .build();
            subscription = subscriptionRepository.save(subscription);

            com.skillbridge.model.Payment payment = com.skillbridge.model.Payment.builder()
                .userId(authUserId)
                .userType(userType)
                .subscription(subscription)
                .amount(amount)
                .currency("EUR")
                .paymentProvider(provider)
                .providerTransactionId(providerTransactionId)
                .status(PaymentStatus.COMPLETED)
                .paidAt(now)
                .build();
            paymentRepository.save(payment);
        }

        // Clear pending_payment + registration metadata after commit so the
        // user_metadata doesn't keep stale plan/order info forever.
        final UUID finalAuthUserId = authUserId;
        final UserType finalUserType = userType;
        final UUID finalSubId = subscription.getId();
        final String finalEmail = supabaseAdminService.getUserEmail(authUserId);
        final Map<String, Object> regMap;
        Object regObj = supabaseAdminService.getUserMetadata(authUserId).get("registration");
        regMap = regObj instanceof Map<?, ?> m ? new HashMap<>((Map<String, Object>) m) : new HashMap<>();
        final String finalDisplayName = userType == UserType.BUSINESS
            ? str(regMap.get("businessName"), "there")
            : str(regMap.get("firstName"), "there");
        final PlanType finalPlanType = planType;
        final BigDecimal finalAmount = amount;
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCommit() {
                    runSignupSideEffects(finalAuthUserId, finalUserType, finalSubId,
                        finalEmail, finalDisplayName, finalPlanType, finalAmount);
                    // Clear metadata that's no longer needed.
                    Map<String, Object> patch = new HashMap<>();
                    patch.put("pending_payment", null);
                    patch.put("registration", null);
                    patch.put("user_type", null);
                    patch.put("email_confirmed", null);
                    try { supabaseAdminService.updateUserMetadata(finalAuthUserId, patch); }
                    catch (Exception e) {
                        logger.warn("Failed to clear pending metadata after payment for {}: {}",
                            finalAuthUserId, e.getMessage());
                    }
                }
            });
        }

        Map<String, Object> result = new HashMap<>();
        result.put("ok", true);
        result.put("email", finalEmail);
        result.put("userType", userType.name());
        result.put("subscriptionId", subscription.getId());
        result.put("authUserId", authUserId);
        return result;
    }
}
