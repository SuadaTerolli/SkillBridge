package com.skillbridge.controller;

import com.skillbridge.service.ReviewService;
import com.skillbridge.component.UserTypeResolver;
import com.skillbridge.dto.request.SubmitReviewRequest;
import com.skillbridge.dto.response.ReviewResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * REST controller for reviews.
 * @RequestMapping("/api/reviews")
 *
 * Endpoints:
 *   POST /api/reviews              → submitReview (201)
 *                                   Body: SubmitReviewRequest
 *                                   Extract reviewerId + reviewerType from JWT
 *
 *   GET  /api/reviews/user/{type}/{id} → getReviewsForUser (200)
 *                                        type = 'student', 'other_user', or 'business'
 *                                        Returns list of reviews with reviewer names
 */

@RestController
@RequestMapping("/api/reviews")
@RequiredArgsConstructor
public class ReviewController {
    private final ReviewService reviewService;
    private final UserTypeResolver userTypeResolver;

    @PostMapping
    public ResponseEntity<Void> submitReview(
            @Valid @RequestBody SubmitReviewRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        reviewService.submitReview(request, userId, userType);
        return ResponseEntity.status(HttpStatus.CREATED).build();
    }

    @GetMapping("/user/{type}/{id}")
    public ResponseEntity<List<ReviewResponse>> getReviewsForUser(
            @PathVariable String type,
            @PathVariable UUID id) {
        return ResponseEntity.ok(reviewService.getReviewsForUser(id, type));
    }

    /** GET /api/reviews/my — get reviews written by the current user */
    @GetMapping("/my")
    public ResponseEntity<List<ReviewResponse>> getMyReviews(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.ok(reviewService.getMyReviews(userId, userType));
    }

    /**
     * DELETE /api/reviews/{id} — delete a review the caller wrote.
     * Service rejects with 403 if the caller is not the original author,
     * and 404 if the id doesn't exist. On success the row is removed
     * entirely, so the review disappears from BOTH the giver's "given"
     * list and the receiver's profile.
     */
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteReview(
            @PathVariable UUID id,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        reviewService.deleteReview(id, userId);
        return ResponseEntity.noContent().build();
    }
}
