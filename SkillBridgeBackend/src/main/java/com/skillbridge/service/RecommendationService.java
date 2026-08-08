package com.skillbridge.service;

import com.skillbridge.dto.request.RecommendationRequest;
import com.skillbridge.dto.response.RecommendationResponse;

import java.util.List;
import java.util.UUID;

/**
 * Service for AI-powered job recommendations using OpenAI.
 *
 * getRecommendations(UUID userId, String userType, RecommendationRequest request):
 *   1. Fetch user's skills: UserSkillRepository.findAllByIdUserIdAndIdUserType()
 *      → extract List<String> of skill names (lowercase)
 *      → if empty → return empty list (no skills = no recommendations)
 *
 *   2. Fetch open jobs: JobRepository.findOpenJobsForRecommendation(LocalDate.now())
 *      → apply filters from request (city, minWage, businessName)
 *      → if no jobs found → return empty list
 *
 *   3. For each job, fetch its required/preferred skills from job_skills
 *      → build a data structure: Map<UUID jobId, List<String> requiredSkillNames + List<String> preferredSkillNames>
 *
 *   4. Build OpenAI prompt (use ChatCompletionRequest with gpt-4o-mini):
 *      System message: "You are a job matching assistant. Rank jobs for a user based on skill match."
 *      User message: JSON with:
 *        - userSkills: ["java", "spring boot", "sql", ...]
 *        - jobs: [{ "id": "...", "title": "...", "requiredSkills": [...], "niceToHaveSkills": [...] }, ...]
 *      Ask: "Return JSON array: [{ jobId, rank, matchScore (0-100), explanation }]"
 *
 *   5. Call OpenAiService.createChatCompletion(request)
 *      → parse the JSON response from choices[0].message.content
 *      → handle parse errors gracefully (log + return empty list)
 *
 *   6. Map result: for each ranked item, fetch the corresponding Job and build RecommendationResponse
 *      → sort by rank ascending
 *      → return List<RecommendationResponse>
 */

public interface RecommendationService {
    List<RecommendationResponse> getRecommendations(UUID userId, String userType, RecommendationRequest request);
}
