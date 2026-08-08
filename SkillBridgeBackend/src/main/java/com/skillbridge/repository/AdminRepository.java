package com.skillbridge.repository;

import com.skillbridge.model.Admin;
import com.skillbridge.model.AdminPermission;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface AdminRepository extends JpaRepository<Admin, UUID> {

    /** Fetch an admin account by email. */
    Optional<Admin> findByEmail(String email);

    /**
     * Fast existence probe — does NOT load the entity, just runs a
     * SELECT 1 against the unique index on `email`. Used by
     * /api/auth/check-email so the inline availability badge can flip
     * to red/green within a network round-trip.
     */
    boolean existsByEmail(String email);

    /** Find the super admin account where addedBy is null. */
    Optional<Admin> findByAddedByIsNull();

    /** Return all currently active admins. */
    List<Admin> findAllByIsActiveTrue();

    /**
     * Find all admins granted a specific permission. Pass the
     * {@link AdminPermission} ENUM, not a String — Hibernate 6 won't
     * coerce the parameter type for `@Enumerated(STRING)` collections
     * and a String triggers
     *   InvalidDataAccessApiUsageException: Argument [MANAGE_REPORTS]
     *   of type [java.lang.String] did not match parameter type
     *   [com.skillbridge.model.AdminPermission]
     * Same root cause as the JPQL repos for Review / Job / Student.
     */
    @Query("SELECT a FROM Admin a WHERE :permission MEMBER OF a.permissions")
    List<Admin> findAllByPermissionsContaining(AdminPermission permission);
}
