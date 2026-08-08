package com.skillbridge.dto.request;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

/**
 * Request body for PUT /api/notifications/preferences
 * Lets users toggle in-app and/or push notifications per type.
 *
 * Locked types (user cannot disable): account_approved, account_rejected,
 *   payment_success, payment_failed
 */

@Data
public class UpdateNotificationPreferenceRequest {
    @NotBlank private String notificationType;
    private Boolean inAppEnabled;
    private Boolean pushEnabled;
}
