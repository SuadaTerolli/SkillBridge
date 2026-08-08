package com.skillbridge.repository;

import com.skillbridge.model.Notification;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Repository
public interface NotificationRepository extends JpaRepository<Notification, UUID> {

    /** Return all notifications for a user, newest first. */
    @Query(value = "SELECT * FROM notifications WHERE user_id = :userId AND user_type = :userType ORDER BY created_at DESC",
           nativeQuery = true)
    List<Notification> findAllByUserIdAndUserTypeOrderByCreatedAtDesc(
        @Param("userId") UUID userId,
        @Param("userType") String userType);

    /** Return unread notifications for a user, newest first. */
    @Query(value = "SELECT * FROM notifications WHERE user_id = :userId AND user_type = :userType AND is_read = false ORDER BY created_at DESC",
           nativeQuery = true)
    List<Notification> findAllByUserIdAndUserTypeAndIsReadFalseOrderByCreatedAtDesc(
        @Param("userId") UUID userId,
        @Param("userType") String userType);

    /** Count unread notifications for a user. */
    @Query(value = "SELECT COUNT(*) FROM notifications WHERE user_id = :userId AND user_type = :userType AND is_read = false",
           nativeQuery = true)
    long countByUserIdAndUserTypeAndIsReadFalse(
        @Param("userId") UUID userId,
        @Param("userType") String userType);

    /**
     * Mark all notifications as read for a user.
     *
     * Also stamps read_at = NOW() on rows transitioning from unread → read so
     * the 24h auto-delete sweep ({@code NotificationCleanupScheduler}) knows
     * when each row first became read. We only set read_at for rows where it
     * is still NULL — re-running mark-all over an already-read row must NOT
     * reset its 24h timer, otherwise notifications could live forever.
     */
    @Transactional
    @Modifying
    @Query(value = "UPDATE notifications SET is_read = true, " +
           "read_at = CASE WHEN read_at IS NULL THEN NOW() ELSE read_at END " +
           "WHERE user_id = :userId AND user_type = :userType",
           nativeQuery = true)
    int markAllAsRead(
        @Param("userId") UUID userId,
        @Param("userType") String userType);

    /**
     * Hard-delete read notifications whose readAt (falling back to
     * createdAt for legacy rows that pre-date the read_at column) is older
     * than the cutoff. Driven by {@code NotificationCleanupScheduler}.
     *
     * <p>The COALESCE fallback fixes the "read 24h ago and still there"
     * bug we saw before: rows marked read on an older build had
     * {@code read_at = NULL}, so the previous WHERE filter excluded them
     * entirely and they stayed forever. Now any read row whose effective
     * timestamp is past the cutoff is removed.
     */
    @Transactional
    @Modifying
    @Query(value = "DELETE FROM notifications WHERE is_read = true " +
           "AND COALESCE(read_at, created_at) < :cutoff",
           nativeQuery = true)
    int deleteReadNotificationsOlderThan(
        @Param("cutoff") java.time.OffsetDateTime cutoff);

    /**
     * Hard-delete every UNREAD notification for this user. Drives the
     * "Delete all unread" button on the notifications pages.
     *
     * <p>Unread rows are the ones the user explicitly hasn't seen yet, so
     * this is a destructive action — only call it when the user opts in
     * explicitly.
     */
    @Transactional
    @Modifying
    @Query(value = "DELETE FROM notifications WHERE user_id = :userId AND user_type = :userType AND is_read = false",
           nativeQuery = true)
    int deleteAllByUserIdAndUserTypeAndIsReadFalse(
        @Param("userId") UUID userId,
        @Param("userType") String userType);

    /**
     * Hard-delete every notification this user has already read. Drives the
     * "Clear read" button on the notifications pages. Unread rows are left
     * in place so the user doesn't lose anything they haven't seen yet.
     */
    @Transactional
    @Modifying
    @Query(value = "DELETE FROM notifications WHERE user_id = :userId AND user_type = :userType AND is_read = true",
           nativeQuery = true)
    int deleteAllByUserIdAndUserTypeAndIsReadTrue(
        @Param("userId") UUID userId,
        @Param("userType") String userType);

    /**
     * Wipe every notification belonging to this user — drives the top-of-
     * page "Delete all" button. Unread rows go too; we trust the user.
     */
    @Transactional
    @Modifying
    @Query(value = "DELETE FROM notifications WHERE user_id = :userId AND user_type = :userType",
           nativeQuery = true)
    int deleteAllByUserIdAndUserType(
        @Param("userId") UUID userId,
        @Param("userType") String userType);
}
