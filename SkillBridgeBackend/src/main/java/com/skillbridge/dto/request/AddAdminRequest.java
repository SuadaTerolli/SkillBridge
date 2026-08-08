package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;
import java.util.List;
import java.util.UUID;

/**
 * Request body for POST /api/admin/admins
 * Only admins with ADD_ADMINS permission can call this.
 *
 * NEW FLOW (no UUID prerequisite):
 *   The frontend just fills in email + password + name + permissions; the
 *   service creates the Supabase auth.users row AND the admins row in one
 *   shot. If a Supabase auth account already exists for the email we re-use
 *   that user's UUID and just key the admins row to it.
 *
 *   `userId` is now optional and only honoured if the caller actually wants
 *   to attach the admin record to a specific pre-existing auth user. Most
 *   callers will leave it null.
 */

@Data
public class AddAdminRequest {

    /** Optional. UUID of an existing Supabase auth user. If null, the service
     *  creates a brand-new auth user using the email + password below. */
    private UUID userId;

    @NotBlank @Email private String email;
    @NotBlank @Size(max = 100) private String firstName;
    @NotBlank @Size(max = 100) private String lastName;

    /** Required when userId is null — we need to create the auth account. */
    private String password;

    /** Optional profile bits the admin can set up front. */
    private String avatarUrl;
    private String phone;

    /**
     * Initial permissions to grant.
     * Can be empty list (no permissions yet) or a subset of valid permissions.
     */
    @NotNull private List<String> permissions;
}
