package com.skillbridge.service;

import java.util.Map;
import java.util.UUID;

/**
 * Service for calling the Supabase Admin REST API from the backend.
 *
 * <p>Capabilities:
 * <ul>
 *   <li>{@link #deleteAuthUser(UUID)} — remove a user from auth.users.</li>
 *   <li>{@link #uploadToBucket(String, String, byte[], String)} — upload a
 *       binary blob into Supabase Storage. Returns the public URL.</li>
 *   <li>{@link #getUserMetadata(UUID)} — read auth.users.raw_user_meta_data.</li>
 *   <li>{@link #updateUserMetadata(UUID, Map)} — patch auth.users.raw_user_meta_data.</li>
 *   <li>{@link #getUserEmail(UUID)} — read the auth.users.email field.</li>
 * </ul>
 *
 * <p>All methods authenticate with the project's <em>service-role key</em>
 * which the frontend never sees.
 */
public interface SupabaseAdminService {

    /**
     * Delete a user record from Supabase's <code>auth.users</code> table.
     * Only called <strong>after</strong> the user's row has been removed
     * from our profile tables. Failures are logged, never re-thrown.
     */
    void deleteAuthUser(UUID userId);

    /**
     * Upload a file into the given Supabase Storage bucket and return the
     * publicly-accessible URL.
     *
     * @param bucket     bucket name (e.g. <code>"student-cards"</code>)
     * @param path       path inside the bucket — typically
     *                   <code>{userId}/{filename}</code>
     * @param bytes      file contents
     * @param contentType MIME type, e.g. <code>"image/jpeg"</code>
     * @return public URL pointing to the uploaded object
     */
    String uploadToBucket(String bucket, String path, byte[] bytes, String contentType);

    /**
     * Generate a time-limited, anonymously-accessible signed URL for a
     * Supabase Storage object that was previously uploaded via
     * {@link #uploadToBucket}. Works regardless of whether the bucket is
     * public or private — the signed URL carries its own auth token and
     * bypasses RLS for the duration of {@code expiresInSeconds}.
     *
     * <p>Used by the admin review page so the student card photo + CV +
     * avatar all render as actual images / PDFs even when the bucket
     * settings or service-role-key permissions prevent us from flipping
     * the bucket to public. Returns the input URL unchanged if it isn't
     * recognised as a Supabase Storage public URL (e.g. an external
     * avatar imported from Google).
     */
    String getSignedUrl(String publicUrl, int expiresInSeconds);

    /**
     * Read a user's metadata from Supabase auth.users.
     * Returns an empty map if the user has no metadata or doesn't exist.
     * Never throws — returns {@code Map.of()} on failure.
     */
    Map<String, Object> getUserMetadata(UUID userId);

    /**
     * Merge the given keys into auth.users.raw_user_meta_data for the user.
     * Existing keys not present in the patch are preserved.
     * Throws BadRequestException on failure.
     */
    void updateUserMetadata(UUID userId, Map<String, Object> metadataPatch);

    /**
     * Read the email field from Supabase auth.users for the given user.
     * Returns null if the user can't be found.
     */
    String getUserEmail(UUID userId);

    /**
     * Find the Supabase auth.users id for a given email address.
     * Returns null if no auth user exists for that email.
     */
    UUID findAuthUserIdByEmail(String email);

    /**
     * Create a new Supabase auth.users record with the given email + password.
     * The account is auto-confirmed (no email confirmation needed). Used by
     * the admin-bootstrap endpoint so admins inserted directly into the
     * admins table can finish creating their login.
     *
     * @return the UUID Supabase assigned to the new auth user
     */
    UUID createAuthUser(String email, String password, java.util.Map<String, Object> metadata);

    /**
     * Update the password of an existing Supabase auth user. Returns true on
     * success, false on failure (logged but not thrown).
     */
    boolean setAuthUserPassword(UUID userId, String password);

    /**
     * Check whether the given email + password combination would let the user
     * sign in. Used by the change-password flow to confirm the user actually
     * knows their current password before we let them rotate it.
     *
     * Implementation: hits Supabase's /auth/v1/token?grant_type=password
     * directly. Returns true on 200, false on 400 ("Invalid login credentials")
     * or any other error.
     */
    boolean verifyPassword(String email, String password);

    /**
     * Trigger a Supabase password-reset email for the given email. The email
     * contains a link to {@code redirectTo} with a recovery token in the URL
     * fragment that the frontend exchanges for a session via
     * {@code supabase.auth.exchangeCodeForSession}. Returns false (logged) if
     * the user doesn't exist or the recover endpoint fails.
     */
    boolean sendPasswordResetEmail(String email, String redirectTo);

    /**
     * Generate a Supabase password-recovery link without sending the email.
     * Returns the action link the user has to click, or null if the user
     * doesn't exist or Supabase declined. Caller is responsible for emailing
     * this link via our own SMTP — Supabase's built-in mailer is unreliable
     * (rate-limited, blocks unknown domains, requires project SMTP config).
     */
    String generatePasswordResetLink(String email, String redirectTo);
}
