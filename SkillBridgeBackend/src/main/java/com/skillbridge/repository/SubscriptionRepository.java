package com.skillbridge.repository;

import com.skillbridge.model.Subscription;
import com.skillbridge.model.SubscriptionStatus;
import com.skillbridge.model.UserType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface SubscriptionRepository extends JpaRepository<Subscription, UUID> {

    /** Return a subscription by user id, user type, and status. */
    Optional<Subscription> findByUserIdAndUserTypeAndStatus(UUID userId, UserType userType, SubscriptionStatus status);

    /** Return subscriptions with the given status and a current period end before the timestamp. */
    List<Subscription> findAllByStatusAndCurrentPeriodEndBefore(SubscriptionStatus status, OffsetDateTime now);

    /** Return all subscriptions for a given user type. */
    List<Subscription> findAllByUserType(UserType userType);

    /** Return the most recently created active subscription for a user. */
    Optional<Subscription> findTopByUserIdAndUserTypeAndStatusOrderByCreatedAtDesc(UUID userId, UserType userType, SubscriptionStatus status);

    /** Return all subscriptions for a given user (every status, newest first). */
    List<Subscription> findAllByUserIdAndUserTypeOrderByCreatedAtDesc(UUID userId, UserType userType);

    /** Return active subscriptions expiring within a given window. Used for expiry-warning notifications. */
    @Query("SELECT s FROM Subscription s WHERE s.status = :status AND s.currentPeriodEnd >= :from AND s.currentPeriodEnd <= :to")
    List<Subscription> findAllExpiringSubscriptions(
        @Param("status") SubscriptionStatus status,
        @Param("from") OffsetDateTime from,
        @Param("to") OffsetDateTime to);
}
