package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import com.skillbridge.model.Business;

/**
 * Public business profile response for GET /api/businesses/{id}/public and GET /api/businesses.
 * Shown to all users including guests.
 * Businesses have NO privacy settings — always fully visible.
 *
 * NEVER includes: email (login email), tax_id, internal account fields.
 * contactEmail and contactPhone are public-facing (filled in by business).
 */

@Data
@Builder
public class BusinessPublicResponse {
    private UUID id;
    private String businessName;
    private String logoUrl;
    private String description;
    private String industry;
    private String websiteUrl;
    private String contactEmail;
    private String contactPhone;
    private String businessCity;
    private String businessCountry;
    private String businessAddress;
    private String companySize;
    private Short foundedYear;
    /** Map-pinned location — used by the public profile to render a Google map. */
    private BigDecimal latitude;
    private BigDecimal longitude;
    private List<ReviewResponse> reviews;     // reviews left FOR this business
    private Double averageStars;
    private Integer reviewCount;

    public static BusinessPublicResponse fromEntity(Business entity, List<ReviewResponse> reviews, Double averageStars, Integer reviewCount) {
        return BusinessPublicResponse.builder()
            .id(entity.getId())
            .businessName(entity.getBusinessName())
            .logoUrl(entity.getLogoUrl())
            .description(entity.getDescription())
            .industry(entity.getIndustry())
            .websiteUrl(entity.getWebsiteUrl())
            .contactEmail(entity.getContactEmail())
            .contactPhone(entity.getPhone())
            .businessCity(entity.getBusinessCity())
            .businessCountry(entity.getBusinessCountry())
            .businessAddress(entity.getAddress())
            // Null-safe — companySize is optional and can be null on rows
            // saved before the column was filled in.
            .companySize(entity.getCompanySize() != null ? entity.getCompanySize().name() : null)
            .foundedYear(entity.getFoundedYear())
            // Map pin — both nullable; the frontend hides the map when either
            // is missing. Stored on Business as BigDecimal so coordinates
            // survive a round-trip without floating-point drift.
            .latitude(entity.getLatitude())
            .longitude(entity.getLongitude())
            .reviews(reviews)
            .averageStars(averageStars)
            .reviewCount(reviewCount)
            .build();
    }
}
