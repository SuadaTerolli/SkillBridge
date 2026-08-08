package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.util.List;
import java.util.UUID;
import com.skillbridge.model.OtherUser;

/**
 * Public other_user profile for GET /api/other-users/{id}/public.
 * Same pattern as StudentPublicResponse but without university fields.
 * Visibility controlled by ProfileVisibility settings.
 * Businesses always see it regardless of settings.
 */

@Data @Builder
public class OtherUserPublicResponse {
    private UUID id;
    private String firstName;
    private String lastName;
    private String avatarUrl;
    private String city;
    private String bio;
    private String occupation;
    private Short workExperienceYears;
    private String cvUrl;
    private List<SkillResponse> skills;
    private List<ReviewResponse> reviews;
    private Double averageStars;
    private Integer reviewCount;

    public static OtherUserPublicResponse fromEntity(OtherUser entity, List<SkillResponse> skills, List<ReviewResponse> reviews, Double averageStars, Integer reviewCount) {
        return OtherUserPublicResponse.builder()
            .id(entity.getId())
            .firstName(entity.getFirstName())
            .lastName(entity.getLastName())
            .avatarUrl(entity.getAvatarUrl())
            .city(entity.getCity())
            .bio(entity.getBio())
            .occupation(entity.getOccupation())
            .workExperienceYears(entity.getWorkExperienceYears())
            .cvUrl(entity.getCvUrl())
            .skills(skills)
            .reviews(reviews)
            .averageStars(averageStars)
            .reviewCount(reviewCount)
            .build();
    }
}
