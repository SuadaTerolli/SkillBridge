package com.skillbridge.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;
import java.util.UUID;

/**
 * Request body for POST /api/jobs/{jobId}/requests
 * Business sends a direct job invitation to a specific user.
 * businessId is taken from JWT — businesses can only send from their own account.
 * Service checks: no existing pending request for this (job + targetUser) → 409 if exists.
 */

@Data
public class SendJobRequestRequest {
    @NotNull private UUID targetUserId;
    @NotBlank private String targetUserType; // 'student' or 'other_user'
}
