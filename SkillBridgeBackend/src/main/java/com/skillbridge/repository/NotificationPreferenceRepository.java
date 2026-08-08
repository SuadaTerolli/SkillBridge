package com.skillbridge.repository;

import com.skillbridge.model.NotificationPreference;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface NotificationPreferenceRepository extends JpaRepository<NotificationPreference, UUID> {

    /** Return all notification preferences for a user. */
    @Query(value = "SELECT * FROM notification_preferences WHERE user_id = :userId AND user_type = :userType",
           nativeQuery = true)
    List<NotificationPreference> findAllByUserIdAndUserType(
        @Param("userId") UUID userId,
        @Param("userType") String userType);

    /** Find a specific notification preference for a user and notification type. */
    @Query(value = "SELECT * FROM notification_preferences WHERE user_id = :userId AND user_type = :userType AND notification_type = :type",
           nativeQuery = true)
    Optional<NotificationPreference> findByUserIdAndUserTypeAndNotificationType(
        @Param("userId") UUID userId,
        @Param("userType") String userType,
        @Param("type") String type);
}
