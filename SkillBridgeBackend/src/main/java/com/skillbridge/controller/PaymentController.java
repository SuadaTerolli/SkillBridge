package com.skillbridge.controller;

import com.skillbridge.service.PaymentService;
import com.skillbridge.component.UserTypeResolver;
import com.skillbridge.dto.request.ConfirmPaymentRequest;
import com.skillbridge.dto.response.SubscriptionResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

/**
 * REST controller for payment and subscription endpoints.
 * @RequestMapping("/api/payments")
 *
 * Endpoints:
 *   POST /api/payments/confirm     → confirmPayment (200)
 *                                   Called by frontend after PayPal or Google Play success
 *                                   Body: ConfirmPaymentRequest
 *                                   Returns: SubscriptionResponse
 *
 *   GET  /api/subscriptions/me     → getMySubscription (200)
 *                                   Returns current subscription with isExpired computed
 *
 * Map GET /api/subscriptions/me here or create a separate SubscriptionController.
 */

@RestController
@RequiredArgsConstructor
public class PaymentController {
    private final PaymentService paymentService;
    private final UserTypeResolver userTypeResolver;

    /** POST /api/payments/confirm — original endpoint */
    @PostMapping("/api/payments/confirm")
    public ResponseEntity<SubscriptionResponse> confirmPayment(
            @Valid @RequestBody ConfirmPaymentRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(paymentService.confirmPayment(request, userId));
    }

    /** POST /api/payments/subscribe — alias used by frontend */
    @PostMapping("/api/payments/subscribe")
    public ResponseEntity<SubscriptionResponse> confirmPaymentAlias(
            @Valid @RequestBody ConfirmPaymentRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(paymentService.confirmPayment(request, userId));
    }

    /** GET /api/subscriptions/me — original endpoint */
    @GetMapping("/api/subscriptions/me")
    public ResponseEntity<SubscriptionResponse> getMySubscription(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.ok(paymentService.getMySubscription(userId, userType));
    }

    /** GET /api/payments/subscription — alias used by frontend */
    @GetMapping("/api/payments/subscription")
    public ResponseEntity<SubscriptionResponse> getMySubscriptionAlias(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.ok(paymentService.getMySubscription(userId, userType));
    }

    /** DELETE /api/subscriptions/me — original endpoint */
    @DeleteMapping("/api/subscriptions/me")
    public ResponseEntity<Void> cancelSubscription(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        paymentService.cancelSubscription(userId, userType);
        return ResponseEntity.noContent().build();
    }

    /** POST /api/payments/cancel — alias used by frontend */
    @PostMapping("/api/payments/cancel")
    public ResponseEntity<Void> cancelSubscriptionAlias(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        paymentService.cancelSubscription(userId, userType);
        return ResponseEntity.noContent().build();
    }

    /**
     * GET /api/subscriptions/me/prorated-price?planType=ANNUAL
     *
     * When a paying user switches plan we don't want to charge them the
     * full new-plan price — we credit them for the unused days remaining on
     * the period they already paid for. This endpoint returns:
     *   {
     *     "fullPrice":   <regular new-plan price>,
     *     "credit":      <prorated credit from current sub>,
     *     "amountDue":   <fullPrice - credit, never negative>,
     *     "currency":    "EUR",
     *     "currentPlanType":      <existing plan or null>,
     *     "currentPlanEndsAt":    <existing currentPeriodEnd or null>,
     *     "daysRemaining":        <number, 0 when no active sub>
     *   }
     *
     * The frontend's /choose-plan calls this when the user already has an
     * active subscription and shows the prorated amount; the PayPal
     * create-order call then uses amountDue.
     */
    @GetMapping("/api/subscriptions/me/prorated-price")
    public ResponseEntity<Map<String, Object>> getProratedPrice(
            @RequestParam String planType,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.ok(
            paymentService.getProratedPrice(userId, userType, planType));
    }

    /**
     * POST /api/payments/paypal/create-order
     * Step 1 of the PayPal payment flow.
     * Creates a PayPal payment and returns the approval URL.
     *
     * Request body:
     *   { "userType": "BUSINESS", "planType": "MONTHLY",
     *     "returnUrl": "http://localhost:3000/payment/success",
     *     "cancelUrl": "http://localhost:3000/payment/cancel" }
     *
     * Response:
     *   { "paymentId": "PAY-xxx", "approvalUrl": "https://www.sandbox.paypal.com/..." }
     *
     * Frontend: redirect user to approvalUrl.
     * After approval, PayPal redirects back with ?paymentId=PAY-xxx&PayerID=xxx.
     * Frontend then calls POST /api/payments/confirm with paymentId to activate account.
     */
    @PostMapping("/api/payments/paypal/create-order")
    public ResponseEntity<Map<String, String>> createPaypalOrder(
            @RequestBody(required = false) Map<String, String> body,
            Authentication authentication) {
        if (body == null) {
            throw new com.skillbridge.exception.BadRequestException(
                "Request body is required: { userType, planType, returnUrl?, cancelUrl? }");
        }
        String userType   = body.get("userType");
        String planType   = body.get("planType");
        if (userType == null || userType.isBlank()) {
            throw new com.skillbridge.exception.BadRequestException("userType is required");
        }
        if (planType == null || planType.isBlank()) {
            throw new com.skillbridge.exception.BadRequestException("planType is required");
        }
        String returnUrl  = body.getOrDefault("returnUrl", "http://localhost:3000/payment/success");
        String cancelUrl  = body.getOrDefault("cancelUrl", "http://localhost:3000/payment/cancel");
        return ResponseEntity.ok(paymentService.createPaypalOrder(userType, planType, returnUrl, cancelUrl));
    }
}
