package com.skillbridge.service;

import com.skillbridge.model.UserType;

import java.util.UUID;

/**
 * Single source of truth for "delete a user account end-to-end".
 *
 * <p>What this does, in one transaction:
 * <ol>
 *   <li>Cancel any active subscription (so PayPal stops billing).</li>
 *   <li>Delete every record that belongs to the user across our DB
 *       (notifications, notification preferences, FCM tokens, payments,
 *       subscriptions, profile visibility, job applications, job requests,
 *       reports filed by the user, pending skill submissions, user-skill
 *       links, jobs posted by a business, …).</li>
 *   <li>Delete the profile row from {@code students} / {@code businesses} /
 *       {@code other_users} / {@code admins}.</li>
 *   <li>Delete the matching Supabase {@code auth.users} entry.</li>
 * </ol>
 *
 * <p>Once you've also applied the optional FK migration that adds
 * {@code ON DELETE CASCADE} from each profile table's {@code id} to
 * {@code auth.users(id)}, the cascade becomes belt-and-suspenders: even if
 * someone bypasses this service and deletes the auth user directly from
 * the Supabase dashboard, the profile row goes away with it. This service
 * still cleans up the side-tables that don't have a direct FK to
 * auth.users, so you should always prefer to call this method.
 */
public interface UserDeletionService {

    /**
     * Delete an existing user (admin / student / business / other_user)
     * along with every record that belongs to them.
     *
     * <p>Idempotent: calling on a userId that no longer has a profile row
     * does nothing useful but does not throw — useful as a "make sure
     * everything is cleaned up" call after a partial failure.
     *
     * @param userId the auth.users.id of the user to delete
     * @param userType which profile table to delete from
     */
    void deleteUser(UUID userId, UserType userType);

    /**
     * Discard a {@code pending_signups} row for a user who hasn't yet
     * finished registration (no auth.users entry yet, no profile row).
     * Used by an admin "reject" flow on a student waiting for approval.
     *
     * @param pendingSignupId the pending_signups.id (NOT an auth.users id)
     */
    void deletePendingSignup(UUID pendingSignupId);
}
