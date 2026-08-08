package com.skillbridge.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * Request body for POST /api/payments/confirm
 * Called by the frontend after a successful PayPal payment (web) or
 * Google Play Billing verification (Android).
 *
 * After confirming:
 *   1. Capture the PayPal order (or verify Google Play purchase token)
 *   2. Create a Payment record (status = 'completed')
 *   3. Create or renew a Subscription record
 *   4. Set isActive = true on the user's table (otherUsers or businesses)
 *   5. Create default notification preferences for the user
 *   6. Send payment_success notification
 */

@Data
public class ConfirmPaymentRequest {

    /** 'paypal' or 'google_play' */
    @NotBlank private String paymentProvider;

    /** PayPal order ID or Google Play purchase token */
    @NotBlank private String providerTransactionId;

    /** 'monthly' or 'annual' */
    @NotBlank private String planType;

    /** 'other_user' or 'business' — which table to activate */
    @NotBlank private String userType;
}
