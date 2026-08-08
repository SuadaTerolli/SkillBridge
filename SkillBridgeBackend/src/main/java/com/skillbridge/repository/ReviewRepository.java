package com.skillbridge.repository;

import com.skillbridge.model.Review;
import com.skillbridge.model.UserType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

/**
 * IMPORTANT: every method that filters on {@code revieweeType} or
 * {@code reviewerType} takes the {@link UserType} ENUM, not a String.
 *
 * Hibernate 6+ enforces strict type matching between query parameters and
 * the field they are compared to. The fields here are
 * {@code @Enumerated(STRING) UserType}, so passing a {@code String} like
 * {@code "STUDENT"} produces:
 *   InvalidDataAccessApiUsageException: Argument [STUDENT] of type
 *   [java.lang.String] did not match parameter type [com.skillbridge.model.UserType]
 *
 * Call sites must convert: pass {@code UserType.STUDENT} (or
 * {@code UserType.valueOf(role.toUpperCase())} when the role arrives as a
 * lowercase string from {@code UserTypeResolver}).
 */
@Repository
public interface ReviewRepository extends JpaRepository<Review, UUID> {

    /** Return all reviews received by a reviewee. */
    List<Review> findAllByRevieweeIdAndRevieweeType(UUID revieweeId, UserType revieweeType);

    /** Return all reviews written by a reviewer. */
    List<Review> findAllByReviewerIdAndReviewerType(UUID reviewerId, UserType reviewerType);

    /** Compute average stars for a reviewee. */
    @Query("SELECT AVG(r.stars) FROM Review r WHERE r.revieweeId = :revieweeId AND r.revieweeType = :revieweeType")
    Double findAverageStarsByRevieweeIdAndRevieweeType(UUID revieweeId, UserType revieweeType);

    @Query("SELECT COUNT(r) FROM Review r WHERE r.revieweeId = :revieweeId AND r.revieweeType = :revieweeType")
    Integer countByRevieweeIdAndRevieweeType(UUID revieweeId, UserType revieweeType);

    /**
     * BATCHED aggregate — one round-trip returns the average stars +
     * review count for every reviewee in {@code ids}. Replaces the
     * per-row callers of {@link #findAverageStarsByRevieweeIdAndRevieweeType}
     * and {@link #countByRevieweeIdAndRevieweeType} on listing
     * endpoints (businesses, students, other-users), where the old
     * pattern was 2×N queries and produced multi-second waits.
     *
     * Returns rows shaped as {@code [revieweeId : UUID, avg : Double,
     * count : Long]}. Call sites materialise into a Map for O(1)
     * lookup while building the response list.
     */
    @Query(
        "SELECT r.revieweeId, AVG(r.stars), COUNT(r) " +
        "FROM Review r " +
        "WHERE r.revieweeType = :revieweeType AND r.revieweeId IN (:ids) " +
        "GROUP BY r.revieweeId")
    List<Object[]> aggregateByRevieweeIds(
        @Param("revieweeType") UserType revieweeType,
        @Param("ids") List<UUID> ids);

    /** Check whether this reviewer has already left a review for a job. */
    boolean existsByReviewerIdAndJobId(UUID reviewerId, UUID jobId);

}
