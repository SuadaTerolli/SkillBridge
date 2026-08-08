package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.time.OffsetDateTime;
import java.util.UUID;
import com.skillbridge.model.JobApplication;

/**
 * Job application response.
 * Used in:
 *   - User's application history list
 *   - Business's applicant list for a job
 *
 * When returned to a business: includes applicant's public profile summary.
 * When returned to the applicant: includes job summary.
 */

@Data @Builder
public class JobApplicationResponse {
    private UUID id;
    private UUID jobId;
    private String jobTitle;
    private UUID businessId;
    private String businessName;
    /** Status of the JOB itself (OPEN / IN_PROGRESS / COMPLETED / CANCELLED) —
     *  needed by the worker side so it can show "Leave a review" only for
     *  jobs the business has actually completed. */
    private String jobStatus;
    private UUID applicantId;
    private String applicantType;
    private String applicantFirstName;   // fetched from student/other_user table
    private String applicantLastName;
    private String applicantAvatarUrl;
    private Double applicantAverageStars;
    private String status;
    private OffsetDateTime appliedAt;
    private OffsetDateTime respondedAt;

    public static JobApplicationResponse fromEntity(JobApplication entity, String jobTitle, String businessName, String applicantFirstName, String applicantLastName, String applicantAvatarUrl, Double applicantAverageStars) {
        return JobApplicationResponse.builder()
            .id(entity.getId())
            .jobId(entity.getJob().getId())
            .jobTitle(jobTitle)
            .businessId(entity.getJob().getBusiness() != null
                ? entity.getJob().getBusiness().getId() : null)
            .businessName(businessName)
            .jobStatus(entity.getJob().getStatus() != null
                ? entity.getJob().getStatus().name() : null)
            .applicantId(entity.getApplicantId())
            .applicantType(entity.getApplicantType().name())
            .applicantFirstName(applicantFirstName)
            .applicantLastName(applicantLastName)
            .applicantAvatarUrl(applicantAvatarUrl)
            .applicantAverageStars(applicantAverageStars)
            .status(entity.getStatus().name())
            .appliedAt(entity.getAppliedAt())
            .respondedAt(entity.getRespondedAt())
            .build();
    }
}
