package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * JPA Entity for the "subscriptions" table.
 *
 * Tracks subscription plans for other_users and businesses.
 *
 * Pricing:
 *   other_user monthly:   3.50 EUR
 *   other_user annual:   38.50 EUR  (= 1 month free vs monthly)
 *   business monthly:    6.99 EUR
 *   business annual:    76.89 EUR   (= 1 month free vs monthly)
 *
 * Payment providers: 'paypal' (web) or 'google_play' (Android).
 * No iOS payment yet (not on App Store).
 *
 * When currentPeriodEnd passes:
 *   - SubscriptionExpiryScheduler sets status='expired' and isActive=false on user table
 *   - User gets a notification and sees Renew button in app
 */

/**
 * TODO: Webhook integration required before going live.
 *
 * Payment flow:
 *   1. User initiates payment (PayPal or Google Play)
 *   2. Subscription is created here with status = PENDING (no access granted yet)
 *   3. Payment provider fires a webhook to your backend:
 *        PayPal:       POST /api/webhooks/paypal
 *        Google Play:  POST /api/webhooks/google-play
 *   4. Webhook handler verifies the signature, then sets:
 *        status = ACTIVE, providerSubscriptionId = <id from provider>
 *   5. Only after step 4 does the user get access.
 *
 * If webhook never arrives (user closed browser, payment declined):
 *   subscription stays PENDING forever — SubscriptionExpiryScheduler ignores PENDING records.
 *
 * Libraries needed:
 *   PayPal:      com.paypal.sdk:checkout-sdk (verify webhook signature)
 *   Google Play: com.google.apis:google-api-services-androidpublisher (verify RTDN)
 */

@Entity
@Table(name = "subscriptions")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class Subscription {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    /** Values: 'other_user', 'business' */
    @Enumerated(EnumType.STRING)
    @Column(name = "user_type", nullable = false, length = 20)
    private UserType userType;

    /** Values: 'monthly', 'annual' */
    @Enumerated(EnumType.STRING)
    @Column(name = "plan_type", nullable = false, length = 10)
    private PlanType planType;

    @Column(name = "amount", nullable = false, precision = 10, scale = 2)
    private BigDecimal amount;

    @Column(name = "currency", nullable = false, length = 3)
    private String currency;

    /** Values: 'active', 'cancelled', 'expired', 'past_due', 'pending' */
    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private SubscriptionStatus status;

    /** Values: 'paypal', 'google_play' */
    @Enumerated(EnumType.STRING)
    @Column(name = "payment_provider", nullable = false, length = 20)
    private PaymentProvider paymentProvider;

    /** Subscription ID from PayPal or Google Play for renewal tracking. */
    @Column(name = "provider_subscription_id", length = 255)
    private String providerSubscriptionId;

    @Column(name = "current_period_start", nullable = false)
    private OffsetDateTime currentPeriodStart;

    @Column(name = "current_period_end", nullable = false)
    private OffsetDateTime currentPeriodEnd;

    @Column(name = "cancelled_at")
    private OffsetDateTime cancelledAt;

    /** True when user has cancelled but subscription is still active until currentPeriodEnd. */
    @Column(name = "cancel_at_period_end", nullable = false)
    private Boolean cancelAtPeriodEnd;

    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        if (id == null) id = UUID.randomUUID();
        createdAt = OffsetDateTime.now();
        updatedAt = OffsetDateTime.now();
        if (currency == null) currency = "EUR";
        if (status == null) status = SubscriptionStatus.PENDING;
        if (cancelAtPeriodEnd == null) cancelAtPeriodEnd = false;
    }

    @PreUpdate
    protected void onUpdate() { updatedAt = OffsetDateTime.now(); }
}
