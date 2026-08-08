package com.skillbridge.dto.request;

import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * Request body for PUT /api/admin/students/{id}/reject
 * Requires 'reject_students' permission.
 * Service sends 'account_rejected' notification BEFORE deleting the student record,
 * then deletes the student and calls SupabaseAdminService.deleteAuthUser().
 */

@Data
public class RejectStudentRequest {
    @Size(max = 1000)
    private String rejectionReason; // optional — explain why rejected
}
