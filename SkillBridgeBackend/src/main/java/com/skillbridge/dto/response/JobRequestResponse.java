package com.skillbridge.dto.response;

import com.skillbridge.model.JobRequest;
import lombok.Builder;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Job request response — the symmetric counterpart to
 * {@link JobApplicationResponse}.
 *
 * A "job request" is the business-initiated invite: the business goes
 * to a worker's profile and asks them to take a specific job. This DTO
 * is returned by both list endpoints:
 *
 *   GET /api/jobs/my-sent-requests       → business sees what they've sent
 *   GET /api/jobs/my-incoming-requests   → student/other_user sees what's been sent to them
 *
 * One DTO with all fields so the frontend can render either perspective
 * from the same shape — the business cares mostly about the
 * targetUser* fields, the worker cares mostly about business* + job*.
 * Anything we can't resolve (e.g. an avatar URL the worker hasn't set
 * yet) is left null; the frontend is built to gracefully handle that.
 */
@Data
@Builder
public class JobRequestResponse {
    private UUID id;
    /** PENDING / ACCEPTED / REJECTED. */
    private String status;
    private OffsetDateTime requestedAt;
    private OffsetDateTime respondedAt;

    /** Job summary so the card has something to title itself with. */
    private UUID jobId;
    private String jobTitle;
    /** Current status of the underlying Job — OPEN, IN_PROGRESS, etc.
     *  Lets the worker see "you accepted this, it's now in progress"
     *  without an extra round-trip. */
    private String jobStatus;

    /** Business that sent the request. */
    private UUID businessId;
    private String businessName;
    private String businessLogoUrl;

    /** Target worker the business invited. */
    private UUID targetUserId;
    /** STUDENT / OTHER_USER. */
    private String targetUserType;
    private String targetUserFirstName;
    private String targetUserLastName;
    private String targetUserAvatarUrl;

    /**
     * Build the DTO from the underlying JobRequest entity plus the
     * enrichment fields the service layer looked up (so we don't have
     * to leak the entire entity graph through JPA's lazy loaders).
     */
    public static JobRequestResponse fromEntity(
            JobRequest entity,
            String jobTitle,
            String jobStatus,
            String businessName,
            String businessLogoUrl,
            String targetUserFirstName,
            String targetUserLastName,
            String targetUserAvatarUrl) {
        return JobRequestResponse.builder()
            .id(entity.getId())
            .status(entity.getStatus() != null ? entity.getStatus().name() : null)
            .requestedAt(entity.getRequestedAt())
            .respondedAt(entity.getRespondedAt())
            .jobId(entity.getJob() != null ? entity.getJob().getId() : null)
            .jobTitle(jobTitle)
            .jobStatus(jobStatus)
            .businessId(entity.getBusiness() != null ? entity.getBusiness().getId() : null)
            .businessName(businessName)
            .businessLogoUrl(businessLogoUrl)
            .targetUserId(entity.getRequestedUserId())
            .targetUserType(entity.getRequestedUserType() != null
                ? entity.getRequestedUserType().name() : null)
            .targetUserFirstName(targetUserFirstName)
            .targetUserLastName(targetUserLastName)
            .targetUserAvatarUrl(targetUserAvatarUrl)
            .build();
    }
}
