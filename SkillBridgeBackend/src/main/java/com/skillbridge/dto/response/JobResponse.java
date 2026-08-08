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
 * Job response for public listing (GET /api/jobs) and business's own job list.
 * Used as the "card" view — not the full detail page.
 *
 * businessName is included (joined from businesses table) so frontend doesn't need extra call.
 * skillNames is included (joined from job_skills + skills).
 */

@Data @Builder
public class JobResponse {
    private UUID id;
    private UUID businessId;
    private String businessName;
    private String businessLogoUrl;
    private String title;
    private String location;
    private Boolean isRemote;
    private BigDecimal wageAmount;
    private String wageType;
    private String currency;
    private LocalDate deadline;
    private String status;
    private List<SkillResponse> requiredSkills;
    private List<SkillResponse> niceToHaveSkills;
    private OffsetDateTime createdAt;
    /** Populated only by my-jobs / business-facing endpoints — the worker
     *  side never sees this. Null when not populated. */
    private Integer applicantCount;
    /** Assigned worker's name (when status is IN_PROGRESS or COMPLETED),
     *  pre-resolved so the business's list page can render "Assigned to <name>"
     *  inline without a separate fetch. */
    private UUID assignedUserId;
    private String assignedUserType;
    private String assignedUserFirstName;
    private String assignedUserLastName;

    public static JobResponse fromEntity(Job entity, String businessName, String businessLogoUrl, List<SkillResponse> requiredSkills, List<SkillResponse> niceToHaveSkills) {
        // Null-defensive: a Job row with an orphan business reference would
        // previously NPE on entity.getBusiness().getId() and prevent the
        // entire list from being serialised. We tolerate the null instead.
        UUID businessId = null;
        try {
            if (entity.getBusiness() != null) businessId = entity.getBusiness().getId();
        } catch (Exception ignore) { /* lazy proxy on a broken FK */ }
        return JobResponse.builder()
            .id(entity.getId())
            .businessId(businessId)
            .businessName(businessName)
            .businessLogoUrl(businessLogoUrl)
            .title(entity.getTitle())
            .location((entity.getJobCity() == null ? "" : entity.getJobCity())
                + ", "
                + (entity.getJobCountry() == null ? "" : entity.getJobCountry()))
            .isRemote(entity.getWorkMode() != null && "REMOTE".equals(entity.getWorkMode().name()))
            .wageAmount(entity.getWageAmount())
            .wageType(entity.getWageType() != null ? entity.getWageType().name() : null)
            .currency(entity.getCurrency())
            .deadline(entity.getDeadline())
            .status(entity.getStatus() != null ? entity.getStatus().name() : null)
            .requiredSkills(requiredSkills)
            .niceToHaveSkills(niceToHaveSkills)
            .createdAt(entity.getCreatedAt())
            .assignedUserId(entity.getAssignedUserId())
            .assignedUserType(entity.getAssignedUserType() != null
                ? entity.getAssignedUserType().name() : null)
            .build();
    }
}
