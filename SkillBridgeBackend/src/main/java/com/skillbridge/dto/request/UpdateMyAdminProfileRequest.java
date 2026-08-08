package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;

/**
 * Request body for PUT /api/admin/admins/me — every admin updating their
 * OWN profile. Permissions are NOT in this DTO because an admin can never
 * change their own permissions; that's controlled exclusively by other
 * admins with MANAGE_ADMIN_PERMISSIONS.
 */
@Data
public class UpdateMyAdminProfileRequest {

    /** New email. Optional — leave null/blank to keep the current one. */
    @Email
    @Size(max = 255)
    private String email;

    @Size(max = 100)
    private String firstName;

    @Size(max = 100)
    private String lastName;

    @Size(max = 20)
    private String phone;

    @Size(max = 1024)
    private String avatarUrl;
}
