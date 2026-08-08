package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * JPA Entity for the "profile_visibility" table.
 *
 * Privacy settings for students and other_users.
 * One row per user. Created when the user first sets their preferences.
 * If no row exists for a user, all defaults apply (nothing hidden).
 *
 * IMPORTANT: Businesses ALWAYS see all profiles regardless of these settings.
 * These settings only affect: guests (not logged in), students, and other_users.
 *
 * hiddenFromGuests = true -> profile not shown in public browsing
 * hiddenFromStudents = true -> other students cannot see this profile
 * hiddenFromOtherUsers = true -> other_users cannot see this profile
 */

@Entity
@Table(name = "profile_visibility")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class ProfileVisibility {

    /** PK = user_id. One row per user. Not auto-generated. */
    @Id
    @Column(name = "user_id", nullable = false)
    private UUID userId;

    /** Values: 'student', 'other_user' */
    @Enumerated(EnumType.STRING)
    @Column(name = "user_type", nullable = false, length = 20)
    private UserType userType;

    @Column(name = "hidden_from_guests", nullable = false)
    private Boolean hiddenFromGuests;

    @Column(name = "hidden_from_students", nullable = false)
    private Boolean hiddenFromStudents;

    @Column(name = "hidden_from_other_users", nullable = false)
    private Boolean hiddenFromOtherUsers;

    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;

    @PrePersist @PreUpdate
    protected void onSave() {
        updatedAt = OffsetDateTime.now();
        if (hiddenFromGuests == null) hiddenFromGuests = false;
        if (hiddenFromStudents == null) hiddenFromStudents = false;
        if (hiddenFromOtherUsers == null) hiddenFromOtherUsers = false;
    }
}
