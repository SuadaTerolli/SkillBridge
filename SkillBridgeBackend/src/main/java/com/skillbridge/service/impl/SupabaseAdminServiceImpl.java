package com.skillbridge.service.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.skillbridge.exception.BadRequestException;
import com.skillbridge.service.SupabaseAdminService;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.BodyInserters;
import org.springframework.web.reactive.function.client.WebClient;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class SupabaseAdminServiceImpl implements SupabaseAdminService {

    private static final Logger logger = LoggerFactory.getLogger(SupabaseAdminServiceImpl.class);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Value("${supabase.url}")
    private String supabaseUrl;

    @Value("${supabase.service-role-key}")
    private String serviceRoleKey;

    private WebClient adminClient() {
        return WebClient.builder()
            .codecs(c -> c.defaultCodecs().maxInMemorySize(4 * 1024 * 1024))
            .build();
    }

    @Override
    public void deleteAuthUser(UUID userId) {
        try {
            adminClient().delete()
                .uri(supabaseUrl + "/auth/v1/admin/users/" + userId)
                .header("Authorization", "Bearer " + serviceRoleKey)
                .header("apikey", serviceRoleKey)
                .retrieve()
                .toBodilessEntity()
                .block();
        } catch (Exception e) {
            logger.error("Failed to delete auth user {} from Supabase: {}", userId, e.getMessage());
            // Don't throw — our DB row is already gone in most callers.
        }
    }

    @Override
    public String uploadToBucket(String bucket, String path, byte[] bytes, String contentType) {
        if (supabaseUrl == null || supabaseUrl.isBlank()) {
            throw new BadRequestException("Supabase storage is not configured");
        }
        // Normalise the Supabase URL — a trailing slash in the env
        // var produced URLs like "https://abc.supabase.co//storage/v1/…"
        // which Supabase serves as 404 "Bucket not found". Stripping
        // here once means every downstream call is safe.
        String base = supabaseUrl.endsWith("/")
            ? supabaseUrl.substring(0, supabaseUrl.length() - 1)
            : supabaseUrl;

        WebClient webClient = WebClient.builder()
            .codecs(c -> c.defaultCodecs().maxInMemorySize(16 * 1024 * 1024))
            .build();

        // PRE-FLIGHT ensureBucket on every upload. Idempotent — Supabase
        // returns 409 "already exists" when the bucket is present and
        // our code treats that as success. Doing this up front means
        // a missing bucket can NEVER be the cause of an upload 404 —
        // the user just sees clean uploads even on a brand-new project
        // or after they delete + recreate the bucket.
        try {
            ensureBucket(webClient, base, bucket);
        } catch (Exception preFlightFailed) {
            // Don't bail — maybe the user's service role key can read
            // but not write buckets. We log it and let the upload try
            // anyway; if the bucket DOES already exist the upload will
            // succeed despite the create-bucket call failing.
            logger.warn("ensureBucket pre-flight for '{}' failed (continuing): {}",
                bucket, preFlightFailed.getMessage());
        }

        try {
            return uploadOnce(webClient, base, bucket, path, bytes, contentType);
        } catch (Exception firstAttempt) {
            // Still a 404 / Bucket-not-found after pre-flight? Try
            // once more after a small backoff — Supabase Storage
            // occasionally takes a beat to propagate a freshly-
            // created bucket to the upload worker.
            String msg = firstAttempt.getMessage() == null
                ? "" : firstAttempt.getMessage();
            boolean stillMissing = msg.contains("Bucket not found")
                || msg.contains("404 Not Found")
                || msg.contains("404 NOT_FOUND");
            if (!stillMissing) {
                logger.error("Failed to upload to bucket {}: {}", bucket, msg);
                throw new BadRequestException(
                    "File upload failed: " + msg);
            }
            try {
                Thread.sleep(400);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            try {
                ensureBucket(webClient, base, bucket);
                return uploadOnce(webClient, base, bucket, path, bytes, contentType);
            } catch (Exception secondAttempt) {
                logger.error("Failed to upload to bucket {} after retry: {}",
                    bucket, secondAttempt.getMessage());
                throw new BadRequestException(
                    "File upload failed: "
                    + (secondAttempt.getMessage() == null
                       ? "Bucket not found and could not be auto-created."
                       : secondAttempt.getMessage()));
            }
        }
    }

    /**
     * Generate a signed URL by POSTing to
     * {@code /storage/v1/object/sign/{bucket}/{path}} with the desired
     * lifetime. Supabase returns a body like
     * {@code {"signedURL":"/object/sign/<bucket>/<path>?token=..."}}; we
     * prefix the host so the caller can hand the URL straight to a
     * browser-side {@code <img>} or {@code <a download>} without any
     * client-side auth header.
     *
     * <p>The input URL is expected to be the public URL we returned from
     * {@link #uploadToBucket}, i.e.
     * {@code <host>/storage/v1/object/public/<bucket>/<path>}. We parse
     * the bucket + path out of it instead of asking callers to keep
     * those values around — the public URL is what's already stored in
     * {@code pending_signups.registration_json}, so signing it directly
     * means we never need to redesign the persisted schema.
     *
     * <p>Falls back to returning the input unchanged when:
     *   • the URL doesn't look like a Supabase Storage public URL
     *     (external Google avatar, etc.);
     *   • the sign API call throws (network blip, bucket not found,
     *     service-role key without sign permission). In that case the
     *     original public URL is at least no worse than what we had
     *     before this helper existed.
     */
    @Override
    public String getSignedUrl(String publicUrl, int expiresInSeconds) {
        if (publicUrl == null || publicUrl.isBlank()) return publicUrl;
        // Recognise: <host>/storage/v1/object/public/<bucket>/<path>
        int marker = publicUrl.indexOf("/storage/v1/object/public/");
        if (marker < 0) return publicUrl;
        String hostPart = publicUrl.substring(0, marker);
        String afterMarker = publicUrl.substring(marker + "/storage/v1/object/public/".length());
        int slash = afterMarker.indexOf('/');
        if (slash <= 0) return publicUrl;
        String bucket = afterMarker.substring(0, slash);
        String path = afterMarker.substring(slash + 1);
        // Path was URL-encoded segment-by-segment at upload time; we
        // need the raw form for the sign call, so decode each segment
        // back. Wrap in try since user-supplied filenames could be
        // anything.
        String rawPath = decodePathSegments(path);

        try {
            WebClient webClient = WebClient.builder()
                .codecs(c -> c.defaultCodecs().maxInMemorySize(2 * 1024 * 1024))
                .build();
            String requestBody = String.format("{\"expiresIn\":%d}", Math.max(60, expiresInSeconds));
            String safePath = encodePathSegments(rawPath);
            String signUrl = hostPart + "/storage/v1/object/sign/" + bucket + "/" + safePath;
            String body = webClient.post()
                .uri(signUrl)
                .header("Authorization", "Bearer " + serviceRoleKey)
                .header("apikey", serviceRoleKey)
                .header("Content-Type", "application/json")
                .body(BodyInserters.fromValue(requestBody))
                .retrieve()
                .bodyToMono(String.class)
                .block();
            if (body == null) return publicUrl;
            JsonNode json = MAPPER.readTree(body);
            String signed = json.path("signedURL").asText(null);
            if (signed == null || signed.isBlank()) {
                signed = json.path("signedUrl").asText(null);
            }
            if (signed == null || signed.isBlank()) return publicUrl;
            // signedURL comes back as "/object/sign/<bucket>/<path>?token=…"
            // — prefix with the host (and /storage/v1 if Supabase didn't
            // already include it) so it's a fully-qualified browser URL.
            if (signed.startsWith("http")) return signed;
            if (signed.startsWith("/storage/v1/")) return hostPart + signed;
            if (signed.startsWith("/")) return hostPart + "/storage/v1" + signed;
            return hostPart + "/storage/v1/" + signed;
        } catch (Exception e) {
            logger.warn("getSignedUrl failed for {} ({}): {}",
                bucket, rawPath, e.getMessage());
            return publicUrl;
        }
    }

    /** Inverse of {@link #encodePathSegments}. */
    private static String decodePathSegments(String path) {
        if (path == null || path.isEmpty()) return "";
        String[] parts = path.split("/");
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            if (i > 0) out.append('/');
            try {
                out.append(java.net.URLDecoder.decode(parts[i],
                    java.nio.charset.StandardCharsets.UTF_8));
            } catch (Exception ignore) {
                out.append(parts[i]);
            }
        }
        return out.toString();
    }

    private String uploadOnce(WebClient webClient, String base, String bucket,
                              String path, byte[] bytes, String contentType) {
        // Encode each path segment so user-supplied bits (UUID is fine,
        // but the filename could theoretically contain spaces or
        // special chars) don't break the URL.
        String safePath = encodePathSegments(path);
        String url = base + "/storage/v1/object/" + bucket + "/" + safePath;
        webClient.post()
            .uri(url)
            .header("Authorization", "Bearer " + serviceRoleKey)
            .header("apikey", serviceRoleKey)
            .header("Content-Type", contentType != null
                ? contentType : MediaType.APPLICATION_OCTET_STREAM_VALUE)
            .header("x-upsert", "true")
            .body(BodyInserters.fromValue(bytes))
            .retrieve()
            .toBodilessEntity()
            .block();
        return base + "/storage/v1/object/public/" + bucket + "/" + safePath;
    }

    /** URL-encode each "/" -separated segment of the path. */
    private static String encodePathSegments(String path) {
        if (path == null || path.isEmpty()) return "";
        String[] parts = path.split("/");
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            if (i > 0) out.append('/');
            try {
                out.append(java.net.URLEncoder.encode(parts[i],
                    java.nio.charset.StandardCharsets.UTF_8));
            } catch (Exception ignore) {
                out.append(parts[i]);
            }
        }
        // URLEncoder uses '+' for spaces — replace with %20 so Supabase
        // is happy.
        return out.toString().replace("+", "%20");
    }

    /**
     * Best-effort create-bucket. 409 (already exists) is silently
     * accepted because we hit this path during a retry — a second caller
     * may have created the bucket in the meantime. Any other error
     * bubbles up so {@link #uploadToBucket} can surface it.
     *
     * <p>When the bucket already exists we ALSO send a PUT to flip its
     * {@code public} flag to true. This is the fix for the
     * "student card photo downloads as JSON" bug: a private bucket's
     * public URL returns a Supabase error JSON (e.g.
     * {@code {"statusCode":"400","error":"Bucket not found","message":"..."}})
     * with content-type {@code application/json}, which the browser
     * happily downloads as a .json file. Previously {@code ensureBucket}
     * only set {@code public:true} on the CREATE call — buckets the user
     * had created earlier in the Supabase dashboard (or that we created
     * before the public flag existed in this code) stayed private
     * forever and every freshly-uploaded photo came back as JSON. The
     * PUT below is idempotent — Supabase silently no-ops if the flag is
     * already set, and 404 / permission errors are downgraded to a warn
     * so a missing-PUT-permission service-role key doesn't break the
     * upload itself.
     */
    private void ensureBucket(WebClient webClient, String base, String bucket) {
        try {
            String body = String.format(
                "{\"id\":\"%s\",\"name\":\"%s\",\"public\":true}",
                bucket, bucket);
            webClient.post()
                .uri(base + "/storage/v1/bucket")
                .header("Authorization", "Bearer " + serviceRoleKey)
                .header("apikey", serviceRoleKey)
                .header("Content-Type", "application/json")
                .body(BodyInserters.fromValue(body))
                .retrieve()
                .toBodilessEntity()
                .block();
            logger.info("Created Supabase Storage bucket on-demand: {}", bucket);
            return;
        } catch (Exception e) {
            String msg = e.getMessage() == null ? "" : e.getMessage();
            // 409 = already exists — fall through to the PUT below so
            // we make sure the bucket is public regardless of how it
            // was originally created. We pre-flight on every upload so
            // the common case is a 409 here.
            boolean alreadyExists = msg.contains("409")
                || msg.toLowerCase().contains("already exists")
                || msg.toLowerCase().contains("duplicate");
            if (!alreadyExists) {
                throw new RuntimeException(
                    "Could not create Supabase Storage bucket '" + bucket
                    + "': " + msg, e);
            }
            logger.debug("Bucket {} already exists, verifying public flag.", bucket);
        }

        // Bucket exists — force the public flag on. This makes the
        // /storage/v1/object/public/<bucket>/<path> URLs we hand back
        // to the frontend actually serve the file bytes instead of a
        // permission-denied JSON error.
        try {
            String updateBody = "{\"public\":true}";
            webClient.put()
                .uri(base + "/storage/v1/bucket/" + bucket)
                .header("Authorization", "Bearer " + serviceRoleKey)
                .header("apikey", serviceRoleKey)
                .header("Content-Type", "application/json")
                .body(BodyInserters.fromValue(updateBody))
                .retrieve()
                .toBodilessEntity()
                .block();
            logger.debug("Ensured bucket {} is public.", bucket);
        } catch (Exception updateErr) {
            // Not fatal — if the service-role key can't PATCH bucket
            // settings, the upload itself probably still works, the
            // user just has to flip the bucket to public manually in
            // the Supabase dashboard once. Logged at warn level so
            // it's discoverable when chasing "files download as JSON".
            logger.warn("Could not set bucket {} to public (uploads will still go through, but public URLs may return a JSON error until the bucket is made public in the Supabase dashboard): {}",
                bucket, updateErr.getMessage());
        }
    }

    /**
     * Fetches the full auth.users record for the given user (id, email, user_metadata, ...).
     * Returns null on failure.
     */
    private JsonNode fetchAuthUser(UUID userId) {
        try {
            String body = adminClient().get()
                .uri(supabaseUrl + "/auth/v1/admin/users/" + userId)
                .header("Authorization", "Bearer " + serviceRoleKey)
                .header("apikey", serviceRoleKey)
                .retrieve()
                .bodyToMono(String.class)
                .block();
            if (body == null) return null;
            return MAPPER.readTree(body);
        } catch (Exception e) {
            logger.warn("Failed to fetch auth.user {} from Supabase: {}", userId, e.getMessage());
            return null;
        }
    }

    @Override
    public Map<String, Object> getUserMetadata(UUID userId) {
        JsonNode user = fetchAuthUser(userId);
        if (user == null) return Map.of();
        JsonNode meta = user.get("user_metadata");
        if (meta == null || meta.isNull() || !meta.isObject()) return Map.of();
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> result = MAPPER.convertValue(meta, Map.class);
            return result != null ? result : Map.of();
        } catch (Exception e) {
            logger.warn("Failed to convert user_metadata for {}: {}", userId, e.getMessage());
            return Map.of();
        }
    }

    @Override
    public void updateUserMetadata(UUID userId, Map<String, Object> metadataPatch) {
        if (metadataPatch == null) metadataPatch = new HashMap<>();

        // Merge with any existing metadata so we don't clobber other keys.
        Map<String, Object> current = new HashMap<>(getUserMetadata(userId));
        // Keys with null values are interpreted as "delete this key".
        for (Map.Entry<String, Object> e : metadataPatch.entrySet()) {
            if (e.getValue() == null) {
                current.remove(e.getKey());
            } else {
                current.put(e.getKey(), e.getValue());
            }
        }

        Map<String, Object> body = Map.of("user_metadata", current);
        try {
            adminClient().put()
                .uri(supabaseUrl + "/auth/v1/admin/users/" + userId)
                .header("Authorization", "Bearer " + serviceRoleKey)
                .header("apikey", serviceRoleKey)
                .header("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                .body(BodyInserters.fromValue(body))
                .retrieve()
                .toBodilessEntity()
                .block();
        } catch (Exception e) {
            logger.error("Failed to update user_metadata for {}: {}", userId, e.getMessage());
            throw new BadRequestException("Failed to update user metadata: " + e.getMessage());
        }
    }

    @Override
    public String getUserEmail(UUID userId) {
        JsonNode user = fetchAuthUser(userId);
        if (user == null) return null;
        JsonNode email = user.get("email");
        if (email == null || email.isNull()) return null;
        return email.asText();
    }

    @Override
    public UUID findAuthUserIdByEmail(String email) {
        if (email == null || email.isBlank()) return null;
        try {
            // Supabase Admin API: GET /auth/v1/admin/users?email=foo@bar.com
            // returns { "users": [...] }
            String body = adminClient().get()
                .uri(supabaseUrl + "/auth/v1/admin/users?email=" + java.net.URLEncoder.encode(
                    email, java.nio.charset.StandardCharsets.UTF_8))
                .header("Authorization", "Bearer " + serviceRoleKey)
                .header("apikey", serviceRoleKey)
                .retrieve()
                .bodyToMono(String.class)
                .block();
            if (body == null) return null;
            JsonNode root = MAPPER.readTree(body);
            JsonNode users = root.has("users") ? root.get("users") : root;
            if (users == null || !users.isArray()) return null;
            for (JsonNode u : users) {
                JsonNode em = u.get("email");
                if (em != null && !em.isNull() && email.equalsIgnoreCase(em.asText())) {
                    JsonNode id = u.get("id");
                    if (id != null && !id.isNull()) return UUID.fromString(id.asText());
                }
            }
            return null;
        } catch (Exception e) {
            logger.warn("findAuthUserIdByEmail failed for {}: {}", email, e.getMessage());
            return null;
        }
    }

    @Override
    public UUID createAuthUser(String email, String password, Map<String, Object> metadata) {
        if (email == null || email.isBlank() || password == null || password.length() < 6) {
            throw new BadRequestException("Email and a password of at least 6 characters are required");
        }
        Map<String, Object> body = new HashMap<>();
        body.put("email", email);
        body.put("password", password);
        // Auto-confirm so the user can sign in immediately — no email needed.
        body.put("email_confirm", true);
        if (metadata != null && !metadata.isEmpty()) {
            body.put("user_metadata", metadata);
        }
        try {
            String response = adminClient().post()
                .uri(supabaseUrl + "/auth/v1/admin/users")
                .header("Authorization", "Bearer " + serviceRoleKey)
                .header("apikey", serviceRoleKey)
                .header("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                .body(BodyInserters.fromValue(body))
                .retrieve()
                .bodyToMono(String.class)
                .block();
            if (response == null) {
                throw new BadRequestException("Empty response from Supabase Admin API");
            }
            JsonNode root = MAPPER.readTree(response);
            JsonNode id = root.get("id");
            if (id == null || id.isNull()) {
                throw new BadRequestException(
                    "Supabase did not return an id for the new auth user: " + response);
            }
            return UUID.fromString(id.asText());
        } catch (BadRequestException e) {
            throw e;
        } catch (Exception e) {
            logger.error("createAuthUser failed for {}: {}", email, e.getMessage());
            throw new BadRequestException("Failed to create auth user: " + e.getMessage());
        }
    }

    @Override
    public boolean setAuthUserPassword(UUID userId, String password) {
        if (userId == null || password == null || password.length() < 6) return false;
        try {
            adminClient().put()
                .uri(supabaseUrl + "/auth/v1/admin/users/" + userId)
                .header("Authorization", "Bearer " + serviceRoleKey)
                .header("apikey", serviceRoleKey)
                .header("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                .body(BodyInserters.fromValue(Map.of("password", password)))
                .retrieve()
                .toBodilessEntity()
                .block();
            return true;
        } catch (Exception e) {
            logger.warn("setAuthUserPassword failed for {}: {}", userId, e.getMessage());
            return false;
        }
    }

    @Override
    public boolean verifyPassword(String email, String password) {
        if (email == null || email.isBlank() || password == null || password.isEmpty()) {
            return false;
        }
        try {
            // /auth/v1/token?grant_type=password returns 200 with an access
            // token if the credentials are valid, or 400
            // ("Invalid login credentials") if not. We don't use the returned
            // token — we just need the boolean.
            adminClient().post()
                .uri(supabaseUrl + "/auth/v1/token?grant_type=password")
                // Auth endpoints take the apikey header (anon or service role
                // both work for the password grant); send service role since
                // it's already what every other admin call uses here.
                .header("apikey", serviceRoleKey)
                .header("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                .body(BodyInserters.fromValue(Map.of(
                    "email", email,
                    "password", password)))
                .retrieve()
                .toBodilessEntity()
                .block();
            return true;
        } catch (Exception e) {
            // 400 = wrong password, 422 = email not confirmed, etc. — all
            // count as "verify failed". Logged at debug so a typo doesn't
            // spam the WARN log on every wrong-password attempt.
            logger.debug("verifyPassword failed for {}: {}", email, e.getMessage());
            return false;
        }
    }

    @Override
    public boolean sendPasswordResetEmail(String email, String redirectTo) {
        if (email == null || email.isBlank()) return false;
        try {
            HashMap<String, Object> body = new HashMap<>();
            body.put("email", email);
            // Supabase's /auth/v1/recover endpoint sends a magic-link reset email.
            // The redirectTo lands on /auth/callback which exchanges the code
            // for a session — same as Google OAuth flow.
            String url = supabaseUrl + "/auth/v1/recover";
            if (redirectTo != null && !redirectTo.isBlank()) {
                url = url + "?redirect_to=" + java.net.URLEncoder.encode(
                    redirectTo, java.nio.charset.StandardCharsets.UTF_8);
            }
            adminClient().post()
                .uri(url)
                .header("Authorization", "Bearer " + serviceRoleKey)
                .header("apikey", serviceRoleKey)
                .header("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                .body(BodyInserters.fromValue(body))
                .retrieve()
                .toBodilessEntity()
                .block();
            return true;
        } catch (Exception e) {
            // Supabase returns 4xx if the user doesn't exist — that's expected
            // for an unknown email. Log at debug, not error.
            logger.debug("sendPasswordResetEmail for {} not delivered: {}", email, e.getMessage());
            return false;
        }
    }

    @Override
    public String generatePasswordResetLink(String email, String redirectTo) {
        if (email == null || email.isBlank()) return null;
        try {
            HashMap<String, Object> body = new HashMap<>();
            body.put("type", "recovery");
            body.put("email", email);
            if (redirectTo != null && !redirectTo.isBlank()) {
                body.put("redirect_to", redirectTo);
            }
            String response = adminClient().post()
                .uri(supabaseUrl + "/auth/v1/admin/generate_link")
                .header("Authorization", "Bearer " + serviceRoleKey)
                .header("apikey", serviceRoleKey)
                .header("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                .body(BodyInserters.fromValue(body))
                .retrieve()
                .bodyToMono(String.class)
                .block();
            if (response == null) return null;
            JsonNode root = MAPPER.readTree(response);
            // Supabase returns either a top-level "action_link" or a nested
            // "properties.action_link" depending on version. Try both.
            JsonNode link = root.get("action_link");
            if (link == null || link.isNull()) {
                JsonNode props = root.get("properties");
                if (props != null) link = props.get("action_link");
            }
            if (link == null || link.isNull()) return null;
            return link.asText();
        } catch (Exception e) {
            logger.debug("generatePasswordResetLink for {} failed: {}", email, e.getMessage());
            return null;
        }
    }
}
