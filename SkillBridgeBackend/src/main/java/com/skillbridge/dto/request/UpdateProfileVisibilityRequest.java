package com.skillbridge.dto.request;

import lombok.Data;

/**
 * Request body for PUT /api/students/me/visibility and PUT /api/other-users/me/visibility
 * All fields are optional — only provided fields are updated.
 *
 * hiddenFromGuests = true     → profile won't appear in public/guest browsing
 * hiddenFromStudents = true   → students cannot view this profile
 * hiddenFromOtherUsers = true → other_users cannot view this profile
 * Businesses ALWAYS see all profiles regardless of these settings.
 *
 * Apply each non-null field, then save. The @PrePersist/@PreUpdate on ProfileVisibility
 * sets updatedAt and fills in defaults automatically.
 */

@Data
public class UpdateProfileVisibilityRequest {
    private Boolean hiddenFromGuests;
    private Boolean hiddenFromStudents;
    private Boolean hiddenFromOtherUsers;
}