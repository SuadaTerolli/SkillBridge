package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;
import com.skillbridge.model.Business;

/**
 * Full business profile response for GET /api/businesses/me.
 * Includes all fields including internal ones (email, isActive, etc.).
 * Used for the business's own profile management page.
 */

@Data
@Builder
public class BusinessResponse {
    private UUID id;
    private String email;
    private String authProvider;
    private String businessName;
    private String contactPersonName;
    private String phone;
    private String logoUrl;
    private String description;
    private String industry;
    private String websiteUrl;
    private String contactEmail;
    private String contactPhone;
    private String businessAddress;
    private String businessCity;
    private String businessCountry;
    private String postalCode;
    private String taxId;
    private String companySize;
    private Short foundedYear;
    /** Map-pinned coordinates so the public profile can render a marker. */
    private BigDecimal latitude;
    private BigDecimal longitude;
    private Boolean isActive;
    private OffsetDateTime createdAt;
    private Double averageStars;
    private Integer reviewCount;

    public static BusinessResponse fromEntity(Business entity, Double averageStars, Integer reviewCount) {
        // Null-safe enum→string: companySize and authProvider may be null
        // (companySize especially because the column is optional). Calling
        // .name() on null otherwise produces a 500 on GET /api/businesses/me.
        return BusinessResponse.builder()
            .id(entity.getId())
            .email(entity.getEmail())
            .authProvider(entity.getAuthProvider() != null ? entity.getAuthProvider().name() : null)
            .businessName(entity.getBusinessName())
            .contactPersonName(entity.getContactPersonName())
            .phone(entity.getPhone())
            .logoUrl(entity.getLogoUrl())
            .description(entity.getDescription())
            .industry(entity.getIndustry())
            .websiteUrl(entity.getWebsiteUrl())
            .contactEmail(entity.getContactEmail())
            .contactPhone(entity.getPhone()) // assuming contactPhone is phone
            .businessAddress(entity.getAddress())
            .businessCity(entity.getBusinessCity())
            .businessCountry(entity.getBusinessCountry())
            .postalCode(entity.getPostalCode())
            .taxId(entity.getTaxId())
            .companySize(entity.getCompanySize() != null ? entity.getCompanySize().name() : null)
            .foundedYear(entity.getFoundedYear())
            .latitude(entity.getLatitude())
            .longitude(entity.getLongitude())
            .isActive(entity.getIsActive())
            .createdAt(entity.getCreatedAt())
            .averageStars(averageStars)
            .reviewCount(reviewCount)
            .build();
    }
}
