package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * JPA Entity for the "admins" table.
 *
 * Admin accounts for the SkillBridge admin panel.
 *
 * Super admin: the first admin, inserted via SQL. Has addedBy = NULL and all permissions.
 * Other admins: added through the app by the super admin. Have only the permissions granted.
 *
 * PERMISSIONS STORAGE
 * Permissions are stored in a SEPARATE table called "admin_permissions".
 */

@Entity
@Table(name = "admins")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class Admin {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "email", nullable = false, unique = true, length = 255)
    private String email;

    @Column(name = "first_name", nullable = false, length = 100)
    private String firstName;

    @Column(name = "last_name", nullable = false, length = 100)
    private String lastName;

    @Column(name = "phone", length = 20)
    private String phone;

    @Column(name = "avatar_url")
    private String avatarUrl;

    /**
     * UUID of the admin who added this admin.
     * NULL = super admin (seeded via SQL, nobody added them).
     */
    @Column(name = "added_by")
    private UUID addedBy;

    /**
     * List of permission strings granted to this admin.
     * Super admin has all permissions. Other admins have only what was assigned.
     *
     * Stored via @ElementCollection in a separate "admin_permissions" table.
     * Hibernate creates, reads, and writes that table automatically.
     *
     * Always initialised to new ArrayList<>() so the field is never null.
     */
    /**
     * EAGER-loaded so that any code path which fetches an Admin (controllers,
     * notification helpers, AdminResponse mappers, etc.) can read .permissions
     * after the JPA session closes. With the default LAZY fetch we kept hitting
     * `LazyInitializationException: failed to lazily initialize a collection of
     * role: com.skillbridge.model.Admin.permissions` whenever an Admin entity
     * was returned to a controller — Spring's open-session-in-view is disabled
     * (`spring.jpa.open-in-view=false`), and the @Enumerated list is so small
     * (a handful of permission strings per admin) that eager fetching is the
     * pragmatic fix.
     */
    @ElementCollection(targetClass = AdminPermission.class, fetch = FetchType.EAGER)
    @Enumerated(EnumType.STRING)
    @CollectionTable(
            name = "admin_permissions",
            joinColumns = @JoinColumn(name = "admin_id")
    )
    @Column(name = "permission", nullable = false)
    @Builder.Default
    private List<AdminPermission> permissions = new ArrayList<>();

    @Column(name = "is_active", nullable = false)
    private Boolean isActive;

    @Column(name = "last_login_at")
    private OffsetDateTime lastLoginAt;

    @Column(name = "added_at", nullable = false, updatable = false)
    private OffsetDateTime addedAt;

    /**
     * Called automatically by Hibernate before the first INSERT.
     * Sets addedAt to the current timestamp and defaults isActive to true.
     */
    @PrePersist
    protected void onCreate() {
        addedAt = OffsetDateTime.now();
        if (isActive == null) isActive = true;
    }
}
