package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import com.skillbridge.model.Admin;
import com.skillbridge.model.AdminPermission;

@Data @Builder
public class AdminResponse {
    private UUID id;
    private String email;
    private String firstName;
    private String lastName;
    private String phone;
    private String avatarUrl;
    private UUID addedBy;
    /**
     * Computed: true if either (a) addedBy is null (seeded super admin) OR
     * (b) the admin holds every permission in the AdminPermission enum.
     * Either way the frontend shows them as "Super Admin" rather than a
     * specific adder email.
     */
    private Boolean isSuperAdmin;
    private List<String> permissions;
    private Boolean isActive;
    private OffsetDateTime lastLoginAt;
    private OffsetDateTime addedAt;
    /**
     * Email of the admin who added this one. Null for super admins (because
     * either no one added them, or they're treated as super admin by full
     * permissions). The frontend renders "Added by <addedByEmail>" so it can
     * skip the awkward "added by super admin" label.
     */
    private String addedByEmail;

    public static AdminResponse fromEntity(Admin entity) {
        boolean hasAllPermissions = entity.getPermissions() != null
            && entity.getPermissions().size() >= AdminPermission.values().length;
        boolean superAdmin = entity.getAddedBy() == null || hasAllPermissions;
        return AdminResponse.builder()
            .id(entity.getId())
            .email(entity.getEmail())
            .firstName(entity.getFirstName())
            .lastName(entity.getLastName())
            .phone(entity.getPhone())
            .avatarUrl(entity.getAvatarUrl())
            .addedBy(entity.getAddedBy())
            .isSuperAdmin(superAdmin)
            .permissions(entity.getPermissions().stream().map(Enum::name).toList())
            .isActive(entity.getIsActive())
            .lastLoginAt(entity.getLastLoginAt())
            .addedAt(entity.getAddedAt())
            .build();
    }
}
