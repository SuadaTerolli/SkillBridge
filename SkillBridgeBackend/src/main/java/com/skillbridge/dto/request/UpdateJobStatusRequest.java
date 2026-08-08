package com.skillbridge.dto.request;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import java.util.UUID;

/**
 * Request body for PATCH /api/jobs/{id}/status
 * Used by businesses to move a job through status stages.
 *
 * Valid transitions:
 *   open → in_progress  (business starts the job)
 *   open → cancelled    (business cancels)
 *   in_progress → completed  (business marks done, must provide assignedUserId + type)
 *
 * When status = 'completed':
 *   assignedUserId and assignedUserType are required (who did the work).
 */

@Data
public class UpdateJobStatusRequest {

    /** New status. Must be one of: 'in_progress', 'completed', 'cancelled' */
    @NotBlank private String status;

    /** Required when status = 'completed'. UUID of the worker who completed the job. */
    private UUID assignedUserId;

    /** Required when status = 'completed'. Values: 'student', 'other_user' */
    private String assignedUserType;
}
