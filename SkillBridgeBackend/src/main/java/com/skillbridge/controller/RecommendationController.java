package com.skillbridge.controller;

import com.skillbridge.service.RecommendationService;
import com.skillbridge.component.UserTypeResolver;
import com.skillbridge.dto.request.RecommendationRequest;
import com.skillbridge.dto.response.RecommendationResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * REST controller for AI job recommendations.
 * @RequestMapping("/api/recommendations")
 *
 * Endpoint:
 *   POST /api/recommendations    → getRecommendations (200)
 *                                  Body: RecommendationRequest (all filters optional)
 *                                  Auth required: must be student or other_user
 *                                  Returns: List<RecommendationResponse> ranked by AI
 *
 * This endpoint calls OpenAI — it may be slow (3-10 seconds).
 * Frontend should show a loading spinner while waiting.
 */

@RestController
@RequestMapping("/api/recommendations")
@RequiredArgsConstructor
public class RecommendationController {
    private final RecommendationService recommendationService;
    private final UserTypeResolver userTypeResolver;

    @PostMapping
    public ResponseEntity<List<RecommendationResponse>> getRecommendations(
            @Valid @RequestBody RecommendationRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.ok(recommendationService.getRecommendations(userId, userType, request));
    }
}
