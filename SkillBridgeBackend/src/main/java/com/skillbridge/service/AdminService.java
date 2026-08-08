package com.skillbridge.service;

import com.skillbridge.dto.request.AddAdminRequest;
import com.skillbridge.dto.request.UpdatePermissionsRequest;
import com.skillbridge.dto.response.AdminResponse;
import com.skillbridge.dto.response.StatisticsResponse;

import java.util.List;
import java.util.UUID;

/**
 * Service for admin management and permission checking.
 *
 * requirePermission(UUID adminId, String permission):
 *   - Fetch admin by id → 404 if not found
 *   - If !admin.isActive → throw ForbiddenException("Admin account is inactive")
 *   - If !admin.permissions.contains(permission) → throw ForbiddenException("Permission denied: " + permission)
 *   - Returns the Admin entity (so callers can use it without fetching again)
 *   - USED BY ALL OTHER ADMIN ENDPOINTS — call this first in every admin method
 *
 * getAdminById(UUID adminId): returns full Admin entity (for internal use)
 *
 * listAllAdmins(UUID requesterId):
 *   - requirePermission(requesterId, "manage_admin_permissions")
 *   - Return all active admins as List<AdminResponse>
 *
 * getAdminDetail(UUID requesterId, UUID targetAdminId):
 *   - requirePermission(requesterId, "manage_admin_permissions")
 *   - Fetch target admin → 404
 *   - Return AdminResponse with full permissions list
 *
 * addAdmin(UUID requesterId, AddAdminRequest request):
 *   - requirePermission(requesterId, "add_admins")
 *   - Check no admin exists with request.userId → 409
 *   - Create Admin entity, set addedBy = requesterId
 *   - Save and return AdminResponse
 *
 * updatePermissions(UUID requesterId, UUID targetAdminId, UpdatePermissionsRequest request):
 *   - requirePermission(requesterId, "manage_admin_permissions")
 *   - Cannot update super admin (addedBy = null) → throw ForbiddenException
 *   - Cannot remove 'manage_admin_permissions' from yourself → throw ForbiddenException
 *   - Update permissions array, save, return AdminResponse
 *
 * removeAdmin(UUID requesterId, UUID targetAdminId):
 *   - requirePermission(requesterId, "remove_admins")
 *   - Cannot remove super admin → throw ForbiddenException
 *   - Cannot remove yourself → throw ForbiddenException
 *   - Set isActive = false, save
 *
 * getStatistics(UUID requesterId):
 *   - requirePermission(requesterId, "view_statistics")
 *   - Query all required counts from repositories
 *   - Build and return StatisticsResponse
 */

public interface AdminService {
    com.skillbridge.model.Admin requirePermission(UUID adminId, String permission);
    /**
     * Return the AdminResponse for the calling admin themselves. Used by the
     * frontend admin layout to gate UI by permission (no requirePermission
     * check — every authenticated admin can see their own permissions).
     */
    AdminResponse getMe(UUID adminId);
    /**
     * Update the calling admin's own profile (email, name, phone, avatar).
     * Permissions are NOT editable here — that's controlled exclusively by
     * other admins with MANAGE_ADMIN_PERMISSIONS.
     */
    AdminResponse updateMyProfile(UUID adminId, com.skillbridge.dto.request.UpdateMyAdminProfileRequest request);
    List<AdminResponse> listAllAdmins(UUID requesterId);
    AdminResponse getAdminDetail(UUID requesterId, UUID targetAdminId);
    AdminResponse addAdmin(UUID requesterId, AddAdminRequest request);
    AdminResponse updatePermissions(UUID requesterId, UUID targetAdminId, UpdatePermissionsRequest request);
    void removeAdmin(UUID requesterId, UUID targetAdminId);
    StatisticsResponse getStatistics(UUID requesterId);
}
