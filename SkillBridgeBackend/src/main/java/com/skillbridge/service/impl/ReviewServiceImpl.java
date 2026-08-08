package com.skillbridge.service.impl;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import lombok.RequiredArgsConstructor;
import com.skillbridge.service.ReviewService;
import com.skillbridge.service.NotificationService;
import com.skillbridge.repository.ReviewRepository;
import com.skillbridge.repository.JobRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.dto.request.SubmitReviewRequest;
import com.skillbridge.dto.response.ReviewResponse;
import com.skillbridge.model.Job;
import com.skillbridge.model.JobStatus;
import com.skillbridge.model.Review;
import com.skillbridge.model.UserType;
import com.skillbridge.exception.BadRequestException;
import com.skillbridge.exception.ConflictException;
import com.skillbridge.exception.ForbiddenException;
import com.skillbridge.exception.NotFoundException;

import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ReviewServiceImpl implements ReviewService {

    private final ReviewRepository reviewRepository;
    private final JobRepository jobRepository;
    private final StudentRepository studentRepository;
    private final OtherUserRepository otherUserRepository;
    private final BusinessRepository businessRepository;
    private final NotificationService notificationService;

    private String resolveDisplayName(UUID userId, UserType userType) {
        return switch (userType) {
            case STUDENT -> studentRepository.findById(userId)
                .map(s -> s.getFirstName() + " " + s.getLastName()).orElse(null);
            case OTHER_USER -> otherUserRepository.findById(userId)
                .map(u -> u.getFirstName() + " " + u.getLastName()).orElse(null);
            case BUSINESS -> businessRepository.findById(userId)
                .map(b -> b.getBusinessName()).orElse(null);
            default -> null;
        };
    }

    private String resolveAvatarUrl(UUID userId, UserType userType) {
        return switch (userType) {
            case STUDENT -> studentRepository.findById(userId).map(s -> s.getAvatarUrl()).orElse(null);
            case OTHER_USER -> otherUserRepository.findById(userId).map(u -> u.getAvatarUrl()).orElse(null);
            case BUSINESS -> businessRepository.findById(userId).map(b -> b.getLogoUrl()).orElse(null);
            default -> null;
        };
    }

    @Override
    public ReviewResponse submitReview(SubmitReviewRequest request, UUID reviewerId, String reviewerType) {
        if (request.getStars() < 1 || request.getStars() > 5) {
            throw new BadRequestException("Stars must be between 1 and 5");
        }

        Job job = jobRepository.findById(request.getJobId())
            .orElseThrow(() -> new NotFoundException("Job not found"));
        if (job.getStatus() != JobStatus.COMPLETED) {
            throw new BadRequestException("Job is not completed");
        }

        UserType reviewerUserType = UserType.valueOf(reviewerType.toUpperCase());
        if (reviewerUserType == UserType.BUSINESS) {
            if (!job.getBusiness().getId().equals(reviewerId)) {
                throw new ForbiddenException("You are not the business that posted this job");
            }
        } else {
            if (!reviewerId.equals(job.getAssignedUserId())) {
                throw new ForbiddenException("You were not assigned to this job");
            }
        }

        if (reviewRepository.existsByReviewerIdAndJobId(reviewerId, request.getJobId())) {
            throw new ConflictException("You have already reviewed this job");
        }

        UserType revieweeUserType = UserType.valueOf(request.getReviewedUserType().toUpperCase());

        Review review = Review.builder()
            .reviewerId(reviewerId)
            .reviewerType(reviewerUserType)
            .revieweeId(request.getReviewedUserId())
            .revieweeType(revieweeUserType)
            .job(job)
            .stars(request.getStars())
            .comment(request.getComment())
            .build();
        review = reviewRepository.save(review);

        notificationService.sendNotification(
            request.getReviewedUserId(), request.getReviewedUserType().toLowerCase(),
            "new_review", "You received a new review",
            "You received a " + request.getStars() + "-star review",
            "review", review.getId());

        String reviewerName = resolveDisplayName(reviewerId, reviewerUserType);
        String reviewerAvatarUrl = resolveAvatarUrl(reviewerId, reviewerUserType);
        return ReviewResponse.fromEntity(review, reviewerName, reviewerAvatarUrl, job.getTitle());
    }

    /**
     * Open a transaction for the whole mapping pass below so the LAZY
     * {@link com.skillbridge.model.Review#getJob() Review.job} relation
     * can be initialized while the Hibernate session is still alive.
     *
     * Without this, with `spring.jpa.open-in-view=false`, the session
     * closes the moment the repository method returns and any later
     * `r.getJob().getId() / .getTitle()` inside the stream below throws
     * `LazyInitializationException`. That 500'd the request silently and
     * the frontend showed an empty list while the count chip — which
     * goes through `countByRevieweeIdAndRevieweeType` and never loads
     * an entity — happily stayed at the correct number.
     */
    @Override
    @Transactional(readOnly = true)
    public List<ReviewResponse> getReviewsForUser(UUID userId, String userType) {
        // Review.revieweeType is @Enumerated(STRING) UserType. Hibernate 6
        // requires the parameter to be the enum itself, not a string — passing
        // a String triggers `InvalidDataAccessApiUsageException`.
        UserType type = UserType.valueOf(userType.toUpperCase());
        return reviewRepository.findAllByRevieweeIdAndRevieweeType(userId, type)
            .stream()
            .map(r -> {
                String name = resolveDisplayName(r.getReviewerId(), r.getReviewerType());
                String avatar = resolveAvatarUrl(r.getReviewerId(), r.getReviewerType());
                String jobTitle = r.getJob() != null ? r.getJob().getTitle() : null;
                return ReviewResponse.fromEntity(r, name, avatar, jobTitle);
            })
            .collect(Collectors.toList());
    }

    @Override
    @Transactional(readOnly = true)
    public List<ReviewResponse> getMyReviews(UUID userId, String userType) {
        // Returns reviews written BY this user (as the reviewer).
        // @Transactional for the same reason as getReviewsForUser above
        // — Review.job is LAZY and we touch it in the mapper.
        UserType reviewerUserType = UserType.valueOf(userType.toUpperCase());
        return reviewRepository.findAllByReviewerIdAndReviewerType(userId, reviewerUserType)
            .stream()
            .map(r -> {
                String name = resolveDisplayName(r.getRevieweeId(), r.getRevieweeType());
                String avatar = resolveAvatarUrl(r.getRevieweeId(), r.getRevieweeType());
                String jobTitle = r.getJob() != null ? r.getJob().getTitle() : null;
                return ReviewResponse.fromEntity(r, name, avatar, jobTitle);
            })
            .collect(Collectors.toList());
    }

    @Override
    public Double getAverageStars(UUID userId, String userType) {
        // Field type is enum — pass the enum, not a string. See note above.
        return reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(
            userId, UserType.valueOf(userType.toUpperCase()));
    }

    @Override
    public void deleteReview(UUID reviewId, UUID requesterId) {
        Review review = reviewRepository.findById(reviewId)
            .orElseThrow(() -> new NotFoundException("Review not found"));
        // Only the original author may delete. Reviewees can dispute via
        // /api/reports but they don't get to silently remove criticism
        // from their own profile.
        if (!review.getReviewerId().equals(requesterId)) {
            throw new ForbiddenException("You can only delete reviews you wrote");
        }
        reviewRepository.delete(review);
    }
}
