package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;
import java.util.UUID;

/**
 * Request body for POST /api/reports
 * Any authenticated user can report any other user.
 * Reporter is identified from JWT.
 */

@Data
public class SubmitReportRequest {

    @NotNull private UUID reportedUserId;
    @NotBlank private String reportedUserType; // 'student', 'other_user', 'business'

    /** Values: 'inappropriate_behavior', 'fraud', 'spam', 'harassment', 'fake_account', 'other' */
    @NotBlank private String reason;

    /** Optional description. Max 2000 chars. */
    @Size(max = 2000) private String description;
}
