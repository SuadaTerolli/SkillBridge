package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.util.List;
import java.util.UUID;
import com.skillbridge.model.Student;

/**
 * Public profile response for GET /api/students/{id}/public
 * Shown to: businesses (always), other students and other_users (if not hidden), guests (if not hidden from guests).
 *
 * NEVER includes: email, phone, address, student card URL, approval info, rejection reason, last login.
 *
 * Businesses always see this regardless of the student's privacy settings.
 * Check ProfileVisibility before returning to non-business viewers.
 *
 * Static factory method: fromEntity(Student student, List<SkillResponse> skills, List<ReviewResponse> reviews, Double averageStars)
 */

@Data
@Builder
public class StudentPublicResponse {
    private UUID id;
    private String firstName;
    private String lastName;
    private String avatarUrl;
    private String city;
    private String bio;
    private String universityName;
    private String fieldOfStudy;
    private String degreeLevel;
    private Short graduationYear;
    private String cvUrl;
    private List<SkillResponse> skills;
    private List<ReviewResponse> reviews;
    private Double averageStars;
    private Integer reviewCount;

    public static StudentPublicResponse fromEntity(Student entity, List<SkillResponse> skills, List<ReviewResponse> reviews, Double averageStars, Integer reviewCount) {
        return StudentPublicResponse.builder()
            .id(entity.getId())
            .firstName(entity.getFirstName())
            .lastName(entity.getLastName())
            .avatarUrl(entity.getAvatarUrl())
            .city(entity.getCity())
            .bio(entity.getBio())
            .universityName(entity.getUniversityName())
            .fieldOfStudy(entity.getFieldOfStudy())
            // Null-safe — degreeLevel can be null when student didn't pick one.
            .degreeLevel(entity.getDegreeLevel() != null ? entity.getDegreeLevel().name() : null)
            .graduationYear(entity.getGraduationYear())
            .cvUrl(entity.getCvUrl())
            .skills(skills)
            .reviews(reviews)
            .averageStars(averageStars)
            .reviewCount(reviewCount)
            .build();
    }
}
