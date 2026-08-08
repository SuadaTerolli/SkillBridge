package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.time.OffsetDateTime;
import java.util.UUID;
import com.skillbridge.model.Review;

/**
 * Review response. Shown on user/business profiles and job detail pages.
 *
 * reviewerName: fetched from the correct user table based on reviewerType.
 * reviewerAvatarUrl: fetched similarly.
 */

@Data @Builder
public class ReviewResponse {
    private UUID id;
    private UUID reviewerId;
    private String reviewerType;
    private String reviewerName;           // fetched: firstName + lastName or businessName
    private String reviewerAvatarUrl;
    private UUID jobId;
    private String jobTitle;
    private Short stars;
    private String comment;
    private OffsetDateTime createdAt;

    public static ReviewResponse fromEntity(Review entity, String reviewerName, String reviewerAvatarUrl, String jobTitle) {
        return ReviewResponse.builder()
            .id(entity.getId())
            .reviewerId(entity.getReviewerId())
            .reviewerType(entity.getReviewerType().name())
            .reviewerName(reviewerName)
            .reviewerAvatarUrl(reviewerAvatarUrl)
            .jobId(entity.getJob().getId())
            .jobTitle(jobTitle)
            .stars(entity.getStars())
            .comment(entity.getComment())
            .createdAt(entity.getCreatedAt())
            .build();
    }
}
