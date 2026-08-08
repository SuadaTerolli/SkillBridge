package com.skillbridge.service;

import com.skillbridge.dto.request.ConfirmPaymentRequest;
import com.skillbridge.dto.response.SubscriptionResponse;

import java.util.Map;
import java.util.UUID;

/**
 * Service for PayPal payment processing and subscription activation.
 *
 * PaymentRepository, OtherUserRepository, BusinessRepository,
 * NotificationService, APIContext (from PayPalConfig).
 *
 * confirmPayment(ConfirmPaymentRequest request, UUID userId):
 *   1. If provider = 'paypal':
 *      - Create PayPal Payment capture:
 *          Payment payment = Payment.get(apiContext, request.getProviderTransactionId())
 *          PaymentExecution execution = new PaymentExecution()
 *          execution.setPayerId(...)
 *          payment.execute(apiContext, execution)
 *      - If capture fails → throw BadRequestException("Payment capture failed")
 *
 *   2. If provider = 'google_play':
 *      - Google Play Billing is verified on the Android client side
 *      - Frontend sends the purchase token after client-side verification
 *      - Backend just records the payment (no server-side capture needed for initial MVP)
 *      - TODO: Add Google Play developer API server-side verification in later phase
 *
 *   3. Calculate subscription period:
 *      - planType 'monthly' → currentPeriodEnd = now + 30 days
 *      - planType 'annual'  → currentPeriodEnd = now + 365 days
 *
 *   4. Create Subscription record (status = 'active')
 *   5. Create Payment record (status = 'completed', paidAt = now)
 *
 *   6. Activate the user:
 *      - If userType = 'other_user': update OtherUser.isActive = true
 *      - If userType = 'business': update Business.isActive = true
 *
 *   7. Create default notification preferences for this user
 *      → NotificationService.createDefaultPreferences(userId, userType)
 *
 *   8. Send 'payment_success' notification to user
 *
 *   9. Return SubscriptionResponse
 *
 * getMySubscription(UUID userId, String userType):
 *   - Fetch active subscription for this user
 *   - Return SubscriptionResponse with isExpired computed
 */

public interface PaymentService {
    SubscriptionResponse confirmPayment(ConfirmPaymentRequest request, UUID userId);
    SubscriptionResponse getMySubscription(UUID userId, String userType);
    void cancelSubscription(UUID userId, String userType);

    /**
     * Compute the prorated amount due when the calling user switches to a
     * different plan. See PaymentController#getProratedPrice for the shape
     * of the returned map.
     */
    java.util.Map<String, Object> getProratedPrice(UUID userId, String userType, String newPlanType);

    /**
     * Creates a PayPal payment order and returns the approval URL.
     * Frontend redirects the user to this URL to approve the payment on PayPal.
     * After approval, PayPal redirects back to the frontend with paymentId + PayerID.
     *
     * @param userType  "OTHER_USER" or "BUSINESS"
     * @param planType  "MONTHLY" or "ANNUAL"
     * @param returnUrl URL PayPal redirects to after user approves (frontend success page)
     * @param cancelUrl URL PayPal redirects to after user cancels
     * @return Map containing "paymentId" and "approvalUrl"
     */
    Map<String, String> createPaypalOrder(String userType, String planType,
                                          String returnUrl, String cancelUrl);

    /**
     * Verifies a Google Play purchase token via the Google Play Developer API.
     * Returns true if the purchase is valid and not consumed/expired.
     *
     * @param packageName      your app's package name (e.g. com.skillbridge.app)
     * @param subscriptionId   the product ID of the subscription in Play Console
     * @param purchaseToken    the token from Google Play Billing Library on device
     * @return true if valid
     */
    boolean verifyGooglePlayPurchase(String packageName, String subscriptionId, String purchaseToken);

    /**
     * Final step of the pay-first signup flow. Verifies the PayPal payment,
     * creates the Supabase auth.users entry with the password the user
     * picked at signup, materialises the matching profile row in
     * businesses / other_users, records Subscription + Payment, then
     * deletes the pending_signups row. Returns
     * <pre>{ ok: true, email, userType }</pre> so the frontend can
     * sign the user in immediately.
     *
     * @param pendingSignupId    PendingSignup.id (NOT the future auth.users id)
     * @param paypalPaymentId    paymentId returned by PayPal on approval
     */
    Map<String, Object> completePendingSignupPayment(UUID pendingSignupId, String paypalPaymentId);

    /**
     * Same as {@link #completePendingSignupPayment} but skips PayPal
     * verification. Used by the mobile flow ("Pay with Apple Pay / Google
     * Pay") where, in dev mode, we don't actually charge — we record the
     * subscription with a dummy provider transaction id so the user can
     * keep going.
     *
     * @param pendingSignupId  PendingSignup.id
     * @param providerLabel    "apple_pay_dev", "google_pay_dev", or similar —
     *                         stored on the Subscription / Payment for audit.
     * @param planType         "MONTHLY" or "ANNUAL"
     */
    Map<String, Object> completePendingSignupSkipPayment(UUID pendingSignupId,
                                                         String providerLabel,
                                                         String planType);

    /**
     * Pay-first flow finalisation for accounts that already have a Supabase
     * auth.users entry — i.e. BUSINESS and OTHER_USER, who are created in
     * auth.users at /signup/start and live there (with their registration in
     * user_metadata) until payment succeeds.
     *
     * <p>Reads pending_payment.{paypalOrderId,planType} from user_metadata,
     * verifies the payment with PayPal, materialises the profile row via
     * PendingRegistrationService, records Subscription + Payment, and clears
     * the pending_payment metadata keys. {@code pending_signups} is NOT
     * touched — those rows are only used for STUDENT approval workflows.
     *
     * @param authUserId      the Supabase auth.users.id (returned by /signup/start)
     * @param paypalPaymentId paymentId returned by PayPal on approval
     */
    Map<String, Object> completeAuthUserSignupPayment(UUID authUserId, String paypalPaymentId);

    /** Same as above for the mobile skip-payment dev path. */
    Map<String, Object> completeAuthUserSkipPayment(UUID authUserId,
                                                    String providerLabel,
                                                    String planType);
}
