package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;
import com.skillbridge.model.Student;

/**
 * Response DTO for GET /api/students/me (full own profile).
 * Also used in admin user detail view.
 * Contains ALL student fields including approval info.
 * NEVER expose this to other students or guests — use StudentPublicResponse for that.
 *
 * Include all fields from Student entity.
 * Static factory method: fromEntity(Student student) — maps entity to this DTO.
 * Never include any password or Supabase internal fields.
 */

@Data
@Builder
public class StudentResponse {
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
    private String universityName;
    private String studentCardUrl;
    private String fieldOfStudy;
    private String degreeLevel;
    private Short enrollmentYear;
    private Short graduationYear;
    private String cvUrl;
    private String approvalStatus;
    private UUID approvedBy;
    private OffsetDateTime approvedAt;
    private String rejectionReason;
    private OffsetDateTime accountExpiresAt;
    /**
     * Computed: true when accountExpiresAt is in the past (now > expiresAt).
     * The frontend uses this to gate the sidebar so an expired student can
     * only see their own profile + the renewal modal.
     */
    private Boolean isExpired;
    private Boolean isActive;
    private OffsetDateTime lastLoginAt;
    private OffsetDateTime createdAt;
    private Double averageStars;      // computed: AVG from reviews table
    private Integer reviewCount;      // computed: COUNT from reviews table

    public static StudentResponse fromEntity(Student entity, Double averageStars, Integer reviewCount) {
        // Null-safe enum→string conversions: gender / degreeLevel / authProvider /
        // approvalStatus all may be null on rows where the user skipped an
        // optional field at signup. Calling .name() on null otherwise crashes
        // GET /api/students/me with a 500 ("Could not load profile").
        return StudentResponse.builder()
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
            .universityName(entity.getUniversityName())
            .studentCardUrl(entity.getStudentCardUrl())
            .fieldOfStudy(entity.getFieldOfStudy())
            .degreeLevel(entity.getDegreeLevel() != null ? entity.getDegreeLevel().name() : null)
            .enrollmentYear(entity.getEnrollmentYear())
            .graduationYear(entity.getGraduationYear())
            .cvUrl(entity.getCvUrl())
            .approvalStatus(entity.getApprovalStatus() != null ? entity.getApprovalStatus().name() : null)
            .approvedBy(entity.getApprovedBy())
            .approvedAt(entity.getApprovedAt())
            .rejectionReason(null) // not in model
            .accountExpiresAt(entity.getAccountExpiresAt())
            .isExpired(entity.getAccountExpiresAt() != null
                && entity.getAccountExpiresAt().isBefore(OffsetDateTime.now()))
            .isActive(entity.getIsActive())
            .lastLoginAt(entity.getLastLoginAt())
            .createdAt(entity.getCreatedAt())
            .averageStars(averageStars)
            .reviewCount(reviewCount)
            .build();
    }
}
