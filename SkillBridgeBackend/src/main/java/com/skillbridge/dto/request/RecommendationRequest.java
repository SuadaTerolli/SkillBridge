package com.skillbridge.dto.request;

import lombok.Data;
import java.math.BigDecimal;
import java.util.List;

/**
 * Request body for POST /api/recommendations
 * All filters are optional — if null/empty, no filtering applied for that criterion.
 * user_id and user_type come from JWT (the requesting student or other_user).
 *
 * Flow in RecommendationService:
 *   1. Fetch user's skills from user_skills table
 *   2. Fetch open jobs matching the filters
 *   3. For each job fetch its required/preferred skills from job_skills
 *   4. Build OpenAI prompt with user skills + job list + skill requirements
 *   5. Get ranked list + explanation from OpenAI
 *   6. Return as RecommendationResponse list
 */

@Data
public class RecommendationRequest {
    private String city;
    private String wageType;
    private BigDecimal minWage;
    private String businessName;
    private List<Integer> skillIds;
    private Integer limit; // max results to return; defaults to 10 if null

    /**
     * When true (default), the backend runs the OpenAI ranking step.
     * When false, the service skips OpenAI entirely and returns the
     * candidate jobs ranked by a fast Java-only skill-overlap heuristic.
     *
     * <p>The frontend uses {@code useAi=false} for the initial page load
     * (instant results), then re-fetches with {@code useAi=true} when the
     * user taps a "Rank with AI" button.
     */
    private Boolean useAi;
}
