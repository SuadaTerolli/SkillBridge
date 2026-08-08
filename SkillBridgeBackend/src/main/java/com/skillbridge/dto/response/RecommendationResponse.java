package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.util.List;

/**
 * AI recommendation response for POST /api/recommendations.
 * Returns ranked list of jobs with AI explanations.
 *
 * Each item in the list is one ranked job.
 * score is the ranking position (1 = best match).
 * explanation is the one-sentence reason from OpenAI.
 */

@Data @Builder
public class RecommendationResponse {
    private Integer rank;
    private JobResponse job;
    private String explanation;   // AI-generated explanation of why this job matches
    private Integer matchScore;   // 0-100 computed match score (for UI display)
}
