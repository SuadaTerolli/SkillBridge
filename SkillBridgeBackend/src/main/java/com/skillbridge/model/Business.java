package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * JPA Entity for the "businesses" table.
 *
 * Business accounts. Require a paid subscription (6.99 EUR/mo or 76.89 EUR/yr).
 * No admin approval needed. isActive = true immediately after payment.
 *
 * Key fields:
 *   - businessName: official registered business name (required)
 *   - contactPersonName: name of the person managing the account (CEO, founder, etc.)
 *   - contactEmail: public-facing contact email (pre-filled with login email, editable)
 *   - description: shown to guests browsing businesses
 *   - businessCity: used for location filtering on jobs
 *   - isActive: false until payment, false again when subscription expires
 *
 * Businesses always see all student/other_user profiles regardless of privacy settings.
 */

@Entity
@Table(name = "businesses")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class Business {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "email", nullable = false, unique = true, length = 255)
    private String email;

    @Enumerated(EnumType.STRING)
    @Column(name = "auth_provider", nullable = false)
    private AuthProvider authProvider;

    @Column(name = "business_name", nullable = false, length = 255)
    private String businessName;

    @Column(name = "contact_person_name", length = 200)
    private String contactPersonName;

    @Column(name = "phone", length = 20)
    private String phone;

    @Column(name = "logo_url")
    private String logoUrl;

    @Column(name = "description")
    private String description;

    @Column(name = "industry", length = 100)
    private String industry;

    @Column(name = "website_url", length = 500)
    private String websiteUrl;

    /** Public contact email — defaults to login email, can be changed. */
    @Column(name = "contact_email", length = 255)
    private String contactEmail;

    @Column(name = "business_city", length = 100)
    private String businessCity;

    @Column(name = "business_country", length = 100)
    private String businessCountry;

    @Column(name = "address")
    private String address;

    @Column(name = "postal_code", length = 20)
    private String postalCode;

    /// Geographic coordinates set by the business via Google Maps picker in the app.
    @Column(name = "latitude", precision = 11, scale = 9)
    private BigDecimal latitude;

    @Column(name = "longitude", precision = 12, scale = 9)
    private BigDecimal longitude;

    /// NIPT
    @Column(name = "tax_id", length = 50)
    private String taxId;

    /** Values: '1-10', '11-50', '51-200', '201-500', '500+' */
    @Enumerated(EnumType.STRING)
    @Column(name = "company_size")
    private CompanySize companySize;

    @Column(name = "founded_year")
    private Short foundedYear;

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
        if (authProvider == null) authProvider = AuthProvider.EMAIL;
        if (isActive == null) isActive = false;
    }

    @PreUpdate
    protected void onUpdate() { updatedAt = OffsetDateTime.now(); }
}
