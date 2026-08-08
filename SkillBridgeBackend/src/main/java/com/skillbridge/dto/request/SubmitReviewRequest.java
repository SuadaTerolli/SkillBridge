package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;
import java.util.UUID;

/**
 * Request body for POST /api/reviews
 *
 * Reviewer is identified from JWT (user_id + user_type passed as header or determined from DB).
 * Service validates:
 *   - The job exists and is completed (status = 'completed')
 *   - The reviewer was involved in this job (either as business or assigned worker)
 *   - No duplicate review (reviewer_id + job_id must be unique)
 */

@Data
public class SubmitReviewRequest {

    @NotNull private UUID reviewedUserId;
    @NotBlank private String reviewedUserType; // 'student', 'other_user', 'business'
    @NotNull private UUID jobId;

    @NotNull @Min(1) @Max(5)
    private Short stars;

    /** Optional written review. */
    @Size(max = 2000) private String comment;
}
