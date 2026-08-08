package com.skillbridge.dto.request;

import jakarta.validation.constraints.NotNull;
import lombok.Data;
import java.time.OffsetDateTime;

/**
 * Request body for PUT /api/admin/students/{id}/approve
 * Requires 'approve_students' permission.
 *
 * Admin sets the account expiry date (usually end of graduation year).
 * Service then:
 *   1. Sets approvalStatus = 'approved'
 *   2. Sets approvedBy = current admin UUID
 *   3. Sets approvedAt = now
 *   4. Sets accountExpiresAt from this request
 *   5. Sends 'account_approved' notification to student
 */

@Data
public class ApproveStudentRequest {

    @NotNull
    private OffsetDateTime accountExpiresAt;
}
