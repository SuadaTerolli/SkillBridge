package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import com.skillbridge.model.Job;

/**
 * Full job detail for GET /api/jobs/{id}.
 * Shown when user taps on a job card.
 * Includes all fields + business public info.
 *
 * applicantCount: how many applications (shown to business, hidden from applicants).
 * userApplicationStatus: if the requesting user has applied, their current status.
 */

@Data @Builder
public class JobDetailResponse {
    private UUID id;
    private BusinessPublicResponse business;
    private String title;
    private String description;
    private String requirements;
    private String location;
    private String jobCity;
    private String jobCountry;
    private String jobAddress;
    private Boolean isRemote;
    private BigDecimal wageAmount;
    private String wageType;
    private String currency;
    private Short estimatedHoursPerWeek;
    private Integer estimatedDurationDays;
    private LocalDate startDate;
    private LocalDate deadline;
    private String status;
    private List<SkillResponse> requiredSkills;
    private List<SkillResponse> niceToHaveSkills;
    private UUID assignedUserId;
    private String assignedUserType;
    /** Assigned worker's name / avatar — populated when assignedUserId is set
     *  so the UI can render "Assigned to: <name>" without an extra fetch. */
    private String assignedUserFirstName;
    private String assignedUserLastName;
    private String assignedUserAvatarUrl;
    private OffsetDateTime completedAt;
    private OffsetDateTime createdAt;
    private Integer applicantCount;           // null for non-business viewers
    private String userApplicationStatus;    // null if user hasn't applied

    public static JobDetailResponse fromEntity(Job entity, BusinessPublicResponse business, List<SkillResponse> requiredSkills, List<SkillResponse> niceToHaveSkills, Integer applicantCount, String userApplicationStatus) {
        return fromEntity(entity, business, requiredSkills, niceToHaveSkills,
            applicantCount, userApplicationStatus, null, null, null);
    }

    public static JobDetailResponse fromEntity(Job entity, BusinessPublicResponse business, List<SkillResponse> requiredSkills, List<SkillResponse> niceToHaveSkills, Integer applicantCount, String userApplicationStatus,
            String assignedUserFirstName, String assignedUserLastName, String assignedUserAvatarUrl) {
        return JobDetailResponse.builder()
            .id(entity.getId())
            .business(business)
            .title(entity.getTitle())
            .description(entity.getDescription())
            .requirements(entity.getRequirements())
            .location(entity.getJobCity() + ", " + entity.getJobCountry())
            .jobCity(entity.getJobCity())
            .jobCountry(entity.getJobCountry())
            .jobAddress(entity.getJobAddress())
            .isRemote(entity.getWorkMode() != null && "REMOTE".equals(entity.getWorkMode().name()))
            .wageAmount(entity.getWageAmount())
            .wageType(entity.getWageType() != null ? entity.getWageType().name() : null)
            .currency(entity.getCurrency())
            .estimatedHoursPerWeek(entity.getEstimatedHoursPerWeek())
            .estimatedDurationDays(entity.getEstimatedDurationDays())
            .startDate(entity.getStartDate())
            .deadline(entity.getDeadline())
            .status(entity.getStatus() != null ? entity.getStatus().name() : null)
            .requiredSkills(requiredSkills)
            .niceToHaveSkills(niceToHaveSkills)
            .assignedUserId(entity.getAssignedUserId())
            .assignedUserType(entity.getAssignedUserType() != null ? entity.getAssignedUserType().name() : null)
            .assignedUserFirstName(assignedUserFirstName)
            .assignedUserLastName(assignedUserLastName)
            .assignedUserAvatarUrl(assignedUserAvatarUrl)
            .completedAt(entity.getCompletedAt())
            .createdAt(entity.getCreatedAt())
            .applicantCount(applicantCount)
            .userApplicationStatus(userApplicationStatus)
            .build();
    }
}
