package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;
import com.skillbridge.model.OtherUser;

/**
 * Full other_user profile for GET /api/other-users/me.
 * Includes all fields including isActive, subscription info link.
 */

@Data @Builder
public class OtherUserResponse {
    private UUID id;
    private String email;
    private String authProvider;
    private String firstName;
    private String lastName;
    private String phone;
    private String avatarUrl;
    private LocalDate dateOfBirth;
    private String gender;
    private String city;
    private String country;
    private String address;
    private String bio;
    private String occupation;
    private Short workExperienceYears;
    private String cvUrl;
    private Boolean isActive;
    private OffsetDateTime createdAt;
    private Double averageStars;
    private Integer reviewCount;

    public static OtherUserResponse fromEntity(OtherUser entity, Double averageStars, Integer reviewCount) {
        // Null-safe enum→string conversions: gender / authProvider may be null
        // for accounts created before those columns were populated, or for any
        // partial signup. Calling .name() on null is the easiest way to crash
        // GET /api/other-users/me with a 500 — and the frontend then shows
        // "Could not load profile" with no useful detail.
        return OtherUserResponse.builder()
            .id(entity.getId())
            .email(entity.getEmail())
            .authProvider(entity.getAuthProvider() != null ? entity.getAuthProvider().name() : null)
            .firstName(entity.getFirstName())
            .lastName(entity.getLastName())
            .phone(entity.getPhone())
            .avatarUrl(entity.getAvatarUrl())
            .dateOfBirth(entity.getDateOfBirth())
            .gender(entity.getGender() != null ? entity.getGender().name() : null)
            .city(entity.getCity())
            .country(entity.getCountry())
            .address(entity.getAddress())
            .bio(entity.getBio())
            .occupation(entity.getOccupation())
            .workExperienceYears(entity.getWorkExperienceYears())
            .cvUrl(entity.getCvUrl())
            .isActive(entity.getIsActive())
            .createdAt(entity.getCreatedAt())
            .averageStars(averageStars)
            .reviewCount(reviewCount)
            .build();
    }
}
