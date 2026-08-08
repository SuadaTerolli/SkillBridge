package com.skillbridge.dto.request;

import jakarta.validation.constraints.NotNull;
import lombok.Data;
import java.util.List;

/**
 * Request body for PUT /api/admin/admins/{id}/permissions
 * Only admins with 'manage_admin_permissions' can call this (super admin only by default).
 *
 * Sends the FULL new permissions array (replaces the old one entirely).
 * Valid permission values:
 *   'approve_students', 'reject_students', 'manage_reports', 'delete_accounts',
 *   'view_statistics', 'add_admins', 'remove_admins', 'manage_admin_permissions'
 *
 * Service validates: cannot remove 'manage_admin_permissions' from yourself.
 * Service validates: cannot modify the super admin's permissions (addedBy = NULL).
 */

@Data
public class UpdatePermissionsRequest {

    @NotNull
    private List<String> permissions;
}
