package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * JPA Entity for the "other_users" table.
 *
 * Non-student users. Require a paid subscription (3.50 EUR/mo or 38.50 EUR/yr).
 * Account is active (isActive=true) immediately after successful payment.
 * No admin approval needed.
 *
 * KEY DIFFERENCE from Student:
 *   - occupation is MANDATORY (NOT NULL)
 *   - No university fields, no student card, no approval flow
 *   - isActive starts as false -> set to true by PaymentService after successful payment
 */

@Entity
@Table(name = "other_users")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class OtherUser {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "email", nullable = false, unique = true, length = 255)
    private String email;

    @Enumerated(EnumType.STRING)
    @Column(name = "auth_provider", nullable = false)
    private AuthProvider authProvider;

    @Column(name = "first_name", nullable = false, length = 100)
    private String firstName;

    @Column(name = "last_name", nullable = false, length = 100)
    private String lastName;

    @Column(name = "phone", length = 20)
    private String phone;

    @Column(name = "avatar_url")
    private String avatarUrl;

    @Column(name = "date_of_birth")
    private LocalDate dateOfBirth;

    /** Values: 'male', 'female', 'other', 'prefer_not_to_say' */
    @Enumerated(EnumType.STRING)
    @Column(name = "gender", length = 20)
    private Gender gender;

    @Column(name = "city", length = 100)
    private String city;

    @Column(name = "country", length = 100)
    private String country;

    @Column(name = "address")
    private String address;

    @Column(name = "postal_code", length = 20)
    private String postalCode;

    @Column(name = "bio")
    private String bio;

    /** Current job title or occupation. */
    @Column(name = "occupation", length = 200)
    private String occupation;

    @Column(name = "work_experience_years")
    private Short workExperienceYears;

    @Column(name = "cv_url")
    private String cvUrl;

    /**
     * Starts as false after registration.
     * Set to true by PaymentService after successful PayPal/Google Play payment.
     * Set back to false by SubscriptionExpiryScheduler when subscription expires.
     */
    @Column(name = "is_active", nullable = false)
    private Boolean isActive;

    @Column(name = "last_login_at")
    private OffsetDateTime lastLoginAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        createdAt = OffsetDateTime.now();
        updatedAt = OffsetDateTime.now();
        if (authProvider == null)  authProvider = AuthProvider.EMAIL;
        if (isActive == null) isActive = false; // false until payment confirmed
    }

    @PreUpdate
    protected void onUpdate() { updatedAt = OffsetDateTime.now(); }
}
