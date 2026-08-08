package com.skillbridge.service;

import com.skillbridge.dto.request.SubmitReviewRequest;
import com.skillbridge.dto.response.ReviewResponse;

import java.util.List;
import java.util.UUID;

/**
 * Service for reviews (mutual ratings between businesses and workers).
 *
 * submitReview(SubmitReviewRequest request, UUID reviewerId, String reviewerType):
 *   1. Fetch the job → 404 if not found
 *   2. Verify job status = 'completed' → 400 BadRequestException if not
 *   3. Verify reviewer was involved in this job:
 *      - If reviewerType = 'business': job.business.id must equal reviewerId
 *      - If reviewerType = 'student' or 'other_user': job.assignedUserId must equal reviewerId
 *      → 403 ForbiddenException if not involved
 *   4. Check no duplicate: existsByReviewerIdAndJobId(reviewerId, jobId) → 409 if exists
 *   5. Validate stars 1-5 (also validated by @Min @Max in request, double-check here)
 *   6. Create Review entity, save
 *   7. Send 'new_review' notification to the reviewee
 *   8. Return ReviewResponse
 *
 * getReviewsForUser(UUID userId, String userType):
 *   - Fetch all reviews where revieweeId = userId and revieweeType = userType
 *   - For each review, fetch reviewer name from the correct table
 *   - Return List<ReviewResponse>
 *
 * getAverageStars(UUID userId, String userType):
 *   - Return Double (null if no reviews) from ReviewRepository
 */

public interface ReviewService {
    ReviewResponse submitReview(SubmitReviewRequest request, UUID reviewerId, String reviewerType);
    List<ReviewResponse> getReviewsForUser(UUID userId, String userType);
    List<ReviewResponse> getMyReviews(UUID userId, String userType);
    Double getAverageStars(UUID userId, String userType);

    /**
     * Delete a review that the caller wrote.
     *
     * Only the reviewer is allowed to delete their own review — anyone
     * else (including the reviewee) gets a 403. The frontend exposes
     * this from the "Reviews I gave" tab on the user's own profile;
     * once deleted, the review disappears from the receiver's profile
     * too because we permanently remove the row.
     *
     * @throws com.skillbridge.exception.NotFoundException  review id doesn't exist
     * @throws com.skillbridge.exception.ForbiddenException caller didn't write it
     */
    void deleteReview(UUID reviewId, UUID requesterId);
}
