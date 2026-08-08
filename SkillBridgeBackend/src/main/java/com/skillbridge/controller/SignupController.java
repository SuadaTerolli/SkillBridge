package com.skillbridge.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.skillbridge.exception.BadRequestException;
import com.skillbridge.exception.ConflictException;
import com.skillbridge.model.PendingSignup;
import com.skillbridge.model.UserType;
import com.skillbridge.repository.AdminRepository;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.PendingSignupRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.service.EmailService;
import com.skillbridge.service.SupabaseAdminService;
import com.skillbridge.util.RateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Endpoints for the new "pay-first, account-after" sign-up flow.
 *
 * Lifecycle:
 *
 *   POST /api/signup/start
 *     Body: { email, password, userType, registration: {...} }
 *     Creates a {@link PendingSignup} row with a random token, sends a
 *     confirmation email containing a link to /email/confirm?token=...
 *     Returns: { ok: true }
 *
 *   GET /api/signup/confirm?token=...
 *     Marks emailConfirmed = true. Returns { userType, token, nextStep } where
 *     nextStep is "account-pending-approval" for STUDENT, "payment" for the
 *     paid user types. The frontend uses this to route the user.
 *
 *   POST /api/signup/paypal/create-order
 *     Body: { token, planType }
 *     Used by businesses / other_users to start the PayPal sandbox flow
 *     while still in pending state. Returns { paymentId, approvalUrl }.
 *
 *   POST /api/signup/paypal/confirm
 *     Body: { token, paypalPaymentId }
 *     Verifies PayPal said "approved", then THIS is the moment we finally:
 *       1) create the Supabase auth.users entry (with the password the user
 *          chose at signup, email_confirm=true so they can sign in
 *          immediately)
 *       2) create the matching row in businesses / other_users (using
 *          auth.users.id as the primary key)
 *       3) record the Subscription + Payment
 *       4) delete the pending_signups row
 *     Returns: { ok: true, email } — the frontend signs the user in via
 *     supabase.auth.signInWithPassword and lands on the welcome screen.
 *
 * No authentication is required on any of these endpoints — the user has
 * no auth account yet. SecurityConfig is opened up accordingly.
 */
@RestController
@RequestMapping("/api/signup")
@RequiredArgsConstructor
public class SignupController {

    private static final Logger log = LoggerFactory.getLogger(SignupController.class);
    private static final ObjectMapper JSON = new ObjectMapper();

    private final PendingSignupRepository pendingSignupRepository;
    private final EmailService emailService;
    private final com.skillbridge.service.PaymentService paymentService;
    private final StudentRepository studentRepository;
    private final BusinessRepository businessRepository;
    private final OtherUserRepository otherUserRepository;
    private final AdminRepository adminRepository;
    private final SupabaseAdminService supabaseAdminService;
    private final RateLimiter rateLimiter;
    // NotificationService is injected so confirmEmail (below) can notify
    // every admin with APPROVE_STUDENTS the moment a student confirms
    // their email — admins were previously left to discover new
    // applications by manually checking the pending-students list. Fan-out
    // is internal to the service (queries the AdminRepository for every
    // active admin holding the permission and inserts one notification
    // row per matching admin).
    private final com.skillbridge.service.NotificationService notificationService;

    @Value("${app.frontend-url:http://localhost:8081}")
    private String frontendUrl;

    /**
     * Master kill-switch for the {@code /skip-payment} dev shortcut.
     * Default {@code true} (sandbox / Expo Go convenience), but
     * production must set {@code signup.allow-skip-payment=false} so
     * the endpoint returns 403 and nobody can create a paid account
     * without actually paying.
     */
    @Value("${signup.allow-skip-payment:true}")
    private boolean allowSkipPayment;

    // ── 1) Start signup ──────────────────────────────────────────────────────

    /**
     * Returns true iff the given string looks like a Supabase auth.users UUID
     * (8-4-4-4-12 hex with dashes). Lets confirmEmail / paypal/* branch on
     * format: with-dashes → BUSINESS/OTHER_USER auth-user-metadata flow,
     * without-dashes → STUDENT pending_signups flow.
     */
    private static boolean looksLikeUuid(String s) {
        if (s == null || s.length() != 36) return false;
        try {
            UUID.fromString(s);
            return true;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    @PostMapping("/start")
    @Transactional
    @SuppressWarnings("unchecked")
    public ResponseEntity<Map<String, Object>> startSignup(
        @RequestBody Map<String, Object> body,
        HttpServletRequest request
    ) {
        // Rate limit by client IP. A bot could otherwise spam this with
        // random emails and burn through our SMTP quota / bloat
        // pending_signups. Limit is configurable via
        // signup.rate-limit.max-requests / signup.rate-limit.window-seconds.
        String ip = clientIp(request);
        if (!rateLimiter.tryAcquire("signup:start:" + ip)) {
            log.warn("Rate limit hit on /signup/start for ip={}", ip);
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).body(Map.of(
                "ok", false,
                "error", "Too many signup attempts. Please wait a few minutes and try again."
            ));
        }
        String email = strLower(body.get("email"));
        String password = str(body.get("password"));
        String userTypeStr = strLower(body.get("userType"));
        Object registration = body.get("registration");

        if (email == null || email.isBlank()) {
            throw new BadRequestException("email is required");
        }
        // Backend-side password policy. Mirrors lib/validation.ts on the
        // frontend so a caller who bypasses the form (e.g. hits the API
        // directly with curl / Postman) gets the same rules: 8-72 chars,
        // at least one uppercase letter, at least one special character,
        // no spaces. The earlier ">= 6 chars" check was easy to bypass
        // and let weak passwords land in Supabase Auth.
        String pwError = checkPasswordStrength(password);
        if (pwError != null) {
            throw new BadRequestException(pwError);
        }
        // No domain-based filtering — every email provider is allowed,
        // including disposable / temporary inboxes. If Supabase Admin API
        // rejects an email at auth-user-creation time, PaymentServiceImpl
        // surfaces a clear error so the user knows to contact support.
        if (userTypeStr == null) {
            throw new BadRequestException("userType is required");
        }
        UserType userType;
        try {
            userType = UserType.valueOf(userTypeStr.toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("userType must be student, business, or other_user");
        }
        if (userType != UserType.STUDENT && userType != UserType.BUSINESS && userType != UserType.OTHER_USER) {
            throw new BadRequestException("Only student, business, and other_user can sign up here.");
        }
        if (!(registration instanceof Map)) {
            throw new BadRequestException("registration object is required");
        }

        // ── Email uniqueness across the entire system ────────────────────
        // One email = one account. We reject up-front (with a friendly 409
        // Conflict) when the email is already used in admins / students /
        // businesses / other_users / Supabase auth.users / a confirmed-but-
        // unfinished pending signup. The user can then go to Sign In or
        // Forgot password instead of starting a duplicate registration.
        if (adminRepository.findByEmail(email).isPresent()
                || studentRepository.findByEmail(email).isPresent()
                || businessRepository.findByEmail(email).isPresent()
                || otherUserRepository.findByEmail(email).isPresent()) {
            throw new ConflictException(
                "An account with this email already exists. Please sign in instead, " +
                "or use \"Forgot password?\" if you don't remember your password.");
        }
        // findAuthUserIdByEmail catches its own errors and returns null
        // on failure, so this never throws even when Supabase Admin is
        // rate-limited / returns 429 / is briefly unreachable. We only
        // raise the friendly "already exists" Conflict when we
        // POSITIVELY find an existing auth user.
        UUID existingAuthUser = null;
        try {
            existingAuthUser = supabaseAdminService.findAuthUserIdByEmail(email);
        } catch (Exception ignore) {
            // Should already be impossible — findAuthUserIdByEmail
            // swallows — but belt-and-braces.
        }
        if (existingAuthUser != null) {
            throw new ConflictException(
                "An account with this email already exists. Please sign in instead, " +
                "or use \"Forgot password?\" if you don't remember your password.");
        }

        // Overwrite an existing pending_signups for the same email so a user
        // re-signing-up doesn't get blocked by a previous unfinished attempt.
        // Whatever userType they pick now wins.
        //
        // Previous implementation looped every UserType, loaded each match,
        // and called entity.delete(). On rapid double-clicks of "Create
        // account" two requests would race: both would load the same row,
        // both would queue a delete, and the second flush would explode
        // with ObjectOptimisticLockingFailureException ("Batch update
        // returned unexpected row count from update [0]; actual row count:
        // 0; expected: 1"). That bubbled up to the user as a backend stack
        // trace popup on the email-sent page.
        //
        // The new bulk-DELETE-by-email query is idempotent (0-row deletes
        // are fine), atomic (one SQL statement), and bypasses the
        // persistence context entirely, so the AES-GCM
        // SensitiveStringConverter never gets invoked on this path.
        pendingSignupRepository.deleteAllByEmailIgnoreCase(email);

        // ── Greeting name ────────────────────────────────────────────────
        String firstName = "there";
        if (registration instanceof Map<?, ?> regMap) {
            Object fn = regMap.get("firstName");
            Object bn = regMap.get("businessName");
            if (fn instanceof String s && !s.isBlank()) firstName = s;
            else if (bn instanceof String s && !s.isBlank()) firstName = s;
        }

        // ── EVERY userType (STUDENT / BUSINESS / OTHER_USER) parks in
        //    pending_signups until they actually become a real account.
        //
        //    Why one path for all three? See the discussion in
        //    SETUP-GUIDE.md, but the short version is: creating the
        //    auth.users row at /signup/start (the old behaviour for
        //    BUSINESS / OTHER_USER) leaves orphaned auth.users rows for
        //    every abandoned PayPal checkout, holds the email hostage so
        //    the user can never sign up cleanly again, and forces /api/auth/me
        //    to invent a "fake user" path that reads from
        //    auth.users.user_metadata. By keeping pre-account state in
        //    pending_signups for everyone, we get one parking lot, one
        //    failure mode, and a guarantee that "exists in auth.users" ⇒
        //    "has a profile row".

        // ── Inline file uploads ──────────────────────────────────────
        // The student card photo, optional CV, optional avatar arrive
        // here as base64 inside the request body so they can be uploaded
        // to Supabase Storage IN THE SAME ROUND-TRIP as the form data.
        // The URLs are written straight into the registration map BEFORE
        // we serialise it, so the moment the pending_signups row is
        // saved, registration_json already contains
        // {"studentCardUrl":"https://..."} and the admin review page
        // sees the file the very first time it loads — no second
        // request, no race window, no chance of an "uploaded after the
        // signup was created" mismatch. Previous two-phase design
        // (separate /upload-document endpoint) was leaving the URL
        // missing because either the second call wasn't getting fired,
        // or its transaction wasn't committing the JSON patch in time.
        Object pendingFilesObj = body.get("pendingFiles");
        Map<String, Object> regMap = (registration instanceof Map<?, ?>)
            ? new HashMap<>((Map<String, Object>) registration)
            : new HashMap<>();
        // Track what actually made it to Supabase Storage vs what the
        // frontend asked us to upload — surfaced in the JSON response
        // so the frontend can compare and pop a loud popup the moment
        // an expected file fails (instead of letting it silently land
        // as "Not provided" on the admin page).
        java.util.List<String> uploadedFields = new java.util.ArrayList<>();
        java.util.List<Map<String, String>> failedFields = new java.util.ArrayList<>();
        int requestedFileCount = (pendingFilesObj instanceof java.util.List<?> l) ? l.size() : 0;
        log.info("/signup/start: received {} inline pendingFile(s) for {}",
            requestedFileCount, email);
        if (pendingFilesObj instanceof java.util.List<?> fileList) {
            for (Object fileObj : fileList) {
                if (!(fileObj instanceof Map<?, ?> fileMap)) continue;
                String bucket = str(fileMap.get("bucket"));
                String fileName = str(fileMap.get("name"));
                String mimeType = str(fileMap.get("mimeType"));
                String b64 = str(fileMap.get("base64"));
                if (bucket == null || b64 == null || b64.isBlank()) {
                    log.warn("/signup/start: skipping pendingFile entry without bucket/base64");
                    continue;
                }
                if (!java.util.Set.of(
                        "student-cards", "cvs", "avatars", "logos")
                        .contains(bucket)) {
                    log.warn("/signup/start: skipping pendingFile with unsupported bucket={}", bucket);
                    continue;
                }
                String regField = switch (bucket) {
                    case "student-cards" -> "studentCardUrl";
                    case "cvs" -> "cvUrl";
                    case "avatars" -> "avatarUrl";
                    case "logos" -> "logoUrl";
                    default -> null;
                };
                if (regField == null) continue;
                byte[] bytes;
                try {
                    bytes = java.util.Base64.getDecoder().decode(b64);
                } catch (IllegalArgumentException badB64) {
                    log.warn("/signup/start: pendingFile {} has invalid base64, skipping",
                        regField);
                    continue;
                }
                if (bytes.length > 50L * 1024 * 1024) {
                    log.warn("/signup/start: pendingFile {} too large ({} bytes), skipping",
                        regField, bytes.length);
                    continue;
                }
                String ext = "";
                if (fileName != null && fileName.contains(".")) {
                    ext = fileName.substring(fileName.lastIndexOf('.')).toLowerCase();
                } else if ("application/pdf".equals(mimeType)) ext = ".pdf";
                else if ("image/png".equals(mimeType)) ext = ".png";
                else if ("image/jpeg".equals(mimeType)
                         || "image/jpg".equals(mimeType)) ext = ".jpg";
                // Word document MIME types — added so a CV picked as
                // .doc / .docx in the signup form lands in Supabase
                // Storage with the right extension instead of getting
                // an empty suffix (which previously rendered as a
                // generic "file" in the admin review page).
                else if ("application/msword".equals(mimeType)) ext = ".doc";
                else if ("application/vnd.openxmlformats-officedocument.wordprocessingml.document".equals(mimeType)) ext = ".docx";
                // Path is namespaced by email-hash + timestamp so two
                // signups for the same email at different times don't
                // collide.
                String path = "pending/"
                    + Integer.toHexString(email.hashCode()) + "/"
                    + System.currentTimeMillis() + "-" + regField + ext;
                try {
                    String publicUrl = supabaseAdminService.uploadToBucket(
                        bucket, path, bytes,
                        mimeType != null ? mimeType : "application/octet-stream");
                    regMap.put(regField, publicUrl);
                    uploadedFields.add(regField);
                    log.info("/signup/start: uploaded {} for {} ({} bytes) -> {}",
                        regField, email, bytes.length, publicUrl);
                } catch (Exception uploadErr) {
                    // Don't abort the whole signup over a single file
                    // failing — the user can re-upload from their
                    // profile after admin approval. We just log loudly
                    // AND surface the failure in the JSON response so
                    // the frontend can pop a clear popup.
                    String reason = uploadErr.getMessage() != null
                        ? uploadErr.getMessage()
                        : uploadErr.getClass().getSimpleName();
                    failedFields.add(Map.of("field", regField, "reason", reason));
                    log.error("/signup/start: upload FAILED for {} (email={}): {}",
                        regField, email, reason, uploadErr);
                }
            }
        }
        log.info("/signup/start: upload summary for {} — requested={}, uploaded={}, failed={}",
            email, requestedFileCount, uploadedFields, failedFields);

        String registrationJson;
        try {
            registrationJson = JSON.writeValueAsString(regMap);
        } catch (Exception e) {
            throw new BadRequestException("registration could not be serialised: " + e.getMessage());
        }

        String token = randomToken();
        PendingSignup ps = PendingSignup.builder()
            .token(token)
            .email(email)
            .userType(userType)
            .password(password)
            .registrationJson(registrationJson)
            .emailConfirmed(false)
            .paymentVerified(false)
            .build();
        ps = pendingSignupRepository.save(ps);

        // Use the request-aware frontend URL so the link in the email
        // is reachable from the device the user just signed up on —
        // see effectiveFrontendUrl(). Previously this hard-coded the
        // configured `frontendUrl`, which was `http://localhost:8081`
        // in dev and unreachable from a phone.
        String confirmUrl = effectiveFrontendUrl(request) + "/email/confirm?token=" + token;
        // Email send is now SYNCHRONOUS (sendSignupConfirmation lost its
        // @Async) so this try/catch actually does something — previously
        // the call returned immediately on the executor thread and the
        // catch was dead code, so the user got "Check your email" even
        // when Gmail rejected the send. With sync send + re-throwing
        // send() helper, an SMTP failure (wrong app password, Gmail
        // quota, blocked sender, etc.) is loud here. We keep the pending
        // row so the user can hit "Resend link" on the check-email page;
        // we just tell the truth in the response.
        boolean emailSent = true;
        String emailError = null;
        try {
            emailService.sendSignupConfirmation(email, firstName, userType.name(), confirmUrl);
        } catch (Exception emailEx) {
            emailSent = false;
            emailError = emailEx.getMessage();
            log.warn("sendSignupConfirmation failed for {} (signup still created): {}",
                email, emailEx.getMessage());
        }

        log.info("Created pending {} signup id={} for {} (emailSent={})",
            userType, ps.getId(), email, emailSent);
        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        resp.put("email", email);
        // Token is retained in the response for backwards compatibility
        // with anything that might still call /upload-document, but the
        // primary flow now is inline uploads above (see "Inline file
        // uploads" block) so the frontend doesn't need to make a
        // second round-trip.
        resp.put("token", token);
        // Echo back exactly which file fields made it to Supabase Storage
        // and which failed. The frontend compares `uploadedFiles`
        // against what it sent and pops a clear "Student card didn't
        // upload" popup if something's missing — that way "Not provided"
        // on the admin page can never sneak past the user again.
        resp.put("uploadedFiles", uploadedFields);
        resp.put("failedFiles", failedFields);
        resp.put("emailSent", emailSent);
        resp.put("message", emailSent
            ? "Check your email for the confirmation link."
            : "Account created. The confirmation email couldn't be sent right now — tap \"Resend link\" on the next page to try again.");
        if (!emailSent && emailError != null) {
            // Useful in dev — surfaces in the JSON next to the friendly
            // message so the user / dev can see the actual SMTP reason.
            resp.put("emailError", emailError);
        }
        return ResponseEntity.ok(resp);
    }

    // ── 2) Confirm email ─────────────────────────────────────────────────────

    @GetMapping("/confirm")
    @Transactional
    public ResponseEntity<Map<String, Object>> confirmEmail(@RequestParam String token) {
        // Single path for all userTypes — every signup now parks in
        // pending_signups, so the token is always a random alphanumeric.
        // (UUID-shaped tokens were the legacy auth-user flow; that path is
        // retired but we still tolerate it gracefully if a stale link
        // arrives, by reporting "link invalid" rather than crashing.)
        if (looksLikeUuid(token)) {
            throw new BadRequestException(
                "This confirmation link is from an older signup flow and is no longer valid. " +
                "Please sign up again.");
        }

        PendingSignup ps = pendingSignupRepository.findByToken(token)
            .orElseThrow(() -> new BadRequestException(
                "This confirmation link is invalid or has already been used."));

        if (ps.getExpiresAt() != null && ps.getExpiresAt().isBefore(OffsetDateTime.now())) {
            pendingSignupRepository.delete(ps);
            throw new BadRequestException(
                "This confirmation link has expired. Please sign up again.");
        }

        ps.setEmailConfirmed(true);
        pendingSignupRepository.save(ps);

        // STUDENT → wait for admin approval. BUSINESS / OTHER_USER → pay.
        String nextStep = ps.getUserType() == UserType.STUDENT
            ? "account-pending-approval"
            : "payment";

        // Notify admins as soon as a STUDENT confirms their email so the
        // application appears on their dashboard without them having to
        // manually refresh /admin/pending-approvals. We only fire on
        // STUDENT (BUSINESS / OTHER_USER pay first and don't need admin
        // review), and we only fire AFTER email confirmation — that way
        // admins don't get pinged for half-finished signups that never
        // verified their inbox. Wrapped in try/catch so a notification
        // failure (e.g. an admin row missing, FCM blip) never breaks the
        // student's confirmation flow.
        if (ps.getUserType() == UserType.STUDENT) {
            try {
                String displayName = friendlyNameFromJson(ps.getRegistrationJson());
                String who = "there".equals(displayName)
                    ? ps.getEmail()
                    : displayName + " (" + ps.getEmail() + ")";
                notificationService.sendToAllAdminsWithPermission(
                    "APPROVE_STUDENTS",
                    "new_student_signup",
                    "New student application",
                    who + " just confirmed their email and is waiting for your review."
                );
            } catch (Exception notifyErr) {
                log.warn("Could not notify admins about new student signup {}: {}",
                    ps.getEmail(), notifyErr.getMessage());
            }
        }

        Map<String, Object> result = new HashMap<>();
        result.put("ok", true);
        result.put("token", token);
        result.put("email", ps.getEmail());
        result.put("userType", ps.getUserType().name());
        result.put("nextStep", nextStep);
        return ResponseEntity.ok(result);
    }

    // ── 2a) Attach a file to an existing pending signup ─────────────────────

    /**
     * Upload a file (student card photo, CV, avatar, business logo) and
     * attach its public URL to an existing {@link PendingSignup} row's
     * registration JSON. No Supabase auth is required — possession of the
     * pending-signup token IS the authorization.
     *
     * <p>This endpoint exists because at signup time the user has no
     * auth.users row yet, so the standard {@code /api/uploads/{bucket}}
     * (which requires a Supabase JWT) cannot be used. Previously the
     * frontend stored picked files in component state and tried to
     * upload them only AFTER sign-in via {@code authRoute.uploadPendingFilesIfAny}
     * — but students can't sign in until an admin approves them, so the
     * upload chain never started and the student card photo never
     * reached the admin review page. This endpoint closes that gap by
     * uploading at signup time and patching the registration JSON
     * directly, so the very moment an admin opens the pending
     * application the student card is visible.
     *
     * <p>Request body is JSON with the file inlined as base64 (rather
     * than multipart) so the existing {@code apiFetch} JSON wrapper on
     * the frontend can call it without a separate multipart code path.
     * Inflation is ~33% which is fine for a single student-card photo.
     *
     * <p>Path is {@code pending/<token>/<timestamp><ext>} so files for a
     * given pending signup are namespaced and the daily cleanup job can
     * sweep them when the pending row expires.
     */
    @PostMapping("/{token}/upload-document")
    @Transactional
    public ResponseEntity<Map<String, Object>> uploadPendingDocument(
            @PathVariable String token,
            @RequestBody Map<String, String> body) {
        // Reject UUID-shaped tokens early — they're from the legacy
        // auth-user signup flow and won't match any pending_signups row.
        if (looksLikeUuid(token)) {
            throw new BadRequestException(
                "This signup link is from an older flow. Please sign up again.");
        }
        PendingSignup ps = pendingSignupRepository.findByToken(token)
            .orElseThrow(() -> new BadRequestException(
                "Pending signup not found. Please sign up again."));

        String bucket = str(body.get("bucket"));
        String name = str(body.get("name"));
        String mimeType = str(body.get("mimeType"));
        String base64 = str(body.get("base64"));
        if (bucket == null || base64 == null) {
            throw new BadRequestException("bucket and base64 are required");
        }
        // Whitelist same buckets as /api/uploads/{bucket} — keeps the
        // public surface tight.
        if (!java.util.Set.of("student-cards", "cvs", "avatars", "logos")
                .contains(bucket)) {
            throw new BadRequestException("Unsupported bucket: " + bucket);
        }

        // Bucket → registration JSON field. Matches the field name the
        // student form sends in the registration object (studentCardUrl,
        // cvUrl, avatarUrl, logoUrl).
        String field = switch (bucket) {
            case "student-cards" -> "studentCardUrl";
            case "cvs" -> "cvUrl";
            case "avatars" -> "avatarUrl";
            case "logos" -> "logoUrl";
            default -> null;
        };

        // Decode and size-check. Cap at 50 MB to match the authenticated
        // upload endpoint — anything bigger is almost certainly a bug
        // (or an attack) on a signup form.
        byte[] bytes;
        try {
            bytes = java.util.Base64.getDecoder().decode(base64);
        } catch (IllegalArgumentException badB64) {
            throw new BadRequestException("base64 payload is not valid base64");
        }
        if (bytes.length > 50L * 1024 * 1024) {
            throw new BadRequestException("File is too large (max 50 MB).");
        }
        // Content-type whitelist same as /api/uploads — images, PDF, and
        // the two Word MIME types so the CV picker on the signup form
        // can accept .doc / .docx in addition to .pdf.
        boolean okMime = mimeType != null && (
            mimeType.startsWith("image/")
            || "application/pdf".equals(mimeType)
            || "application/msword".equals(mimeType)
            || "application/vnd.openxmlformats-officedocument.wordprocessingml.document".equals(mimeType)
        );
        if (!okMime) {
            throw new BadRequestException("Only image, PDF or Word (.doc / .docx) files are allowed.");
        }

        // Pick an extension from the filename or mime type so the
        // public URL has a sensible suffix the browser can use to
        // render the file inline.
        String ext = "";
        if (name != null && name.contains(".")) {
            ext = name.substring(name.lastIndexOf('.')).toLowerCase();
        } else if ("application/pdf".equals(mimeType)) ext = ".pdf";
        else if ("image/png".equals(mimeType)) ext = ".png";
        else if ("image/jpeg".equals(mimeType) || "image/jpg".equals(mimeType)) ext = ".jpg";
        else if ("application/msword".equals(mimeType)) ext = ".doc";
        else if ("application/vnd.openxmlformats-officedocument.wordprocessingml.document".equals(mimeType)) ext = ".docx";
        String path = "pending/" + token + "/" + System.currentTimeMillis() + ext;

        String publicUrl = supabaseAdminService.uploadToBucket(
            bucket, path, bytes, mimeType);

        // Patch the registration JSON so the admin review page picks
        // the URL up automatically (the existing pendingStudentSummary
        // reads studentCardUrl / cvUrl / avatarUrl straight out of the
        // registration map).
        if (field != null) {
            try {
                @SuppressWarnings("unchecked")
                Map<String, Object> reg = JSON.readValue(
                    ps.getRegistrationJson(), Map.class);
                reg.put(field, publicUrl);
                ps.setRegistrationJson(JSON.writeValueAsString(reg));
                pendingSignupRepository.save(ps);
            } catch (Exception jsonEx) {
                log.warn("Could not patch registration JSON with {} URL: {}",
                    field, jsonEx.getMessage());
            }
        }
        log.info("Attached {} ({} bytes) to pending signup {}",
            field, bytes.length, ps.getId());

        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        resp.put("url", publicUrl);
        resp.put("field", field);
        return ResponseEntity.ok(resp);
    }

    // ── 2b) Resend confirmation email ────────────────────────────────────────

    /**
     * Re-send the confirmation email for an unconfirmed pending signup.
     *
     * The frontend "Check your email" page calls this when the user clicks
     * "Resend link". We can't use Supabase's built-in resend here because in
     * the pay-first flow there's no Supabase auth user yet — the row is in
     * pending_signups.
     *
     * Returns 200 even if the email is unknown so we don't leak which email
     * addresses are registered.
     */
    @PostMapping("/resend-email")
    @Transactional
    public ResponseEntity<Map<String, Object>> resendConfirmation(
        @RequestBody Map<String, String> body,
        HttpServletRequest request
    ) {
        String email = strLower(body.get("email"));
        if (email == null || email.isBlank()) {
            throw new BadRequestException("email is required");
        }

        // Single path: every userType parks in pending_signups, so resend
        // is just "find the row by email + still-unconfirmed and send the
        // confirmation link again". We try every UserType — if the same
        // email appears twice (which startSignup already prevents at write
        // time) we just resend the first match.
        for (UserType t : UserType.values()) {
            Optional<PendingSignup> match = pendingSignupRepository
                .findByEmailIgnoreCaseAndUserType(email, t);
            if (match.isEmpty() || Boolean.TRUE.equals(match.get().getEmailConfirmed())) continue;
            PendingSignup ps = match.get();
            // Same effectiveFrontendUrl helper as startSignup() above so
            // the resend link is also reachable from the caller's
            // device (phone via LAN IP / laptop via localhost).
            String confirmUrl = effectiveFrontendUrl(request) + "/email/confirm?token=" + ps.getToken();
            emailService.sendSignupConfirmation(
                email,
                friendlyNameFromJson(ps.getRegistrationJson()),
                ps.getUserType().name(),
                confirmUrl);
            log.info("Resent {} confirmation email for pending signup id={}",
                ps.getUserType(), ps.getId());
            break; // only resend once
        }

        // Always 200 — never leak whether the email exists.
        return ResponseEntity.ok(Map.of(
            "ok", true,
            "message", "If that email has a pending signup, we've resent the confirmation link."
        ));
    }

    private static String friendlyNameFromJson(String json) {
        if (json == null) return "there";
        try {
            Map<?, ?> reg = JSON.readValue(json, Map.class);
            Object fn = reg.get("firstName");
            Object bn = reg.get("businessName");
            if (fn instanceof String s && !s.isBlank()) return s;
            if (bn instanceof String s && !s.isBlank()) return s;
        } catch (Exception ignore) { /* fall through */ }
        return "there";
    }

    // ── 3) PayPal create-order (token-based, no signin yet) ──────────────────

    @PostMapping("/paypal/create-order")
    @Transactional
    public ResponseEntity<Map<String, String>> createPendingPaypalOrder(
            @RequestBody Map<String, String> body) {
        String token = body.get("token");
        String planType = body.get("planType");
        String returnUrl = body.getOrDefault("returnUrl", frontendUrl + "/payment");
        String cancelUrl = body.getOrDefault("cancelUrl", frontendUrl + "/payment");

        if (token == null || token.isBlank()) throw new BadRequestException("token is required");
        if (planType == null) throw new BadRequestException("planType is required");

        // Single path: every signup lives in pending_signups until
        // /paypal/confirm materialises it. Reject UUID-shaped tokens early
        // so a stale link from the old auth-user flow doesn't crash here.
        if (looksLikeUuid(token)) {
            throw new BadRequestException(
                "This signup link is from an older flow and is no longer valid. " +
                "Please sign up again.");
        }

        PendingSignup ps = pendingSignupRepository.findByToken(token)
            .orElseThrow(() -> new BadRequestException("Pending signup not found. Please sign up again."));
        if (Boolean.FALSE.equals(ps.getEmailConfirmed())) {
            throw new BadRequestException("Please confirm your email first.");
        }
        if (ps.getUserType() == UserType.STUDENT) {
            throw new BadRequestException("Students do not pay — they wait for admin approval.");
        }

        Map<String, String> order = paymentService.createPaypalOrder(
            ps.getUserType().name(), planType, returnUrl, cancelUrl);

        // Remember the order id and the chosen plan so /confirm can verify them.
        ps.setPlanType(planType.toUpperCase());
        ps.setPaypalOrderId(order.get("paymentId"));
        pendingSignupRepository.save(ps);

        return ResponseEntity.ok(order);
    }

    // ── 4) PayPal confirm — THIS is where the account finally gets created ──

    @PostMapping("/paypal/confirm")
    @Transactional
    public ResponseEntity<Map<String, Object>> confirmPendingPayment(
            @RequestBody Map<String, String> body) {
        String token = body.get("token");
        String paymentId = body.get("paypalPaymentId");
        if (token == null || paymentId == null) {
            throw new BadRequestException("token and paypalPaymentId are required");
        }

        // Single path: pending_signups token. UUID-shaped tokens are from the
        // legacy auth-user flow; reject them with a friendly message.
        if (looksLikeUuid(token)) {
            throw new BadRequestException(
                "This signup link is from an older flow. Please sign up again.");
        }

        Optional<PendingSignup> psOpt = pendingSignupRepository.findByToken(token);
        if (psOpt.isEmpty()) {
            // Idempotency: if the token is already gone we assume the user
            // already completed payment in another tab / via the PayPal
            // webhook. Returning a non-error response prevents the frontend
            // from showing a scary failure on the second confirm attempt.
            return ResponseEntity.ok(Map.of(
                "ok", true,
                "alreadyCompleted", true,
                "message", "Your account has already been created. Please sign in."
            ));
        }
        PendingSignup ps = psOpt.get();

        if (ps.getUserType() == UserType.STUDENT) {
            throw new BadRequestException("Students do not pay.");
        }
        if (Boolean.FALSE.equals(ps.getEmailConfirmed())) {
            throw new BadRequestException("Email not confirmed yet.");
        }

        // The service method handles: verify PayPal, decrypt the saved
        // password, create the auth.users row, materialise the profile row,
        // record Subscription + Payment, delete the pending_signups row.
        // It is @Transactional and on rollback we manually delete the
        // auth.users row that was created earlier in the call (see
        // PaymentServiceImpl.completePendingSignupPayment).
        Map<String, Object> result = paymentService.completePendingSignupPayment(
            ps.getId(), paymentId);
        return ResponseEntity.ok(result);
    }

    /**
     * Mobile (Android / iOS) "skip the actual charge" path.
     *
     * On mobile we don't open PayPal — instead we show "Pay with Apple Pay" /
     * "Pay with Google Pay" buttons that, in dev, just call this endpoint.
     * It does everything {@code /paypal/confirm} does (creates the auth user,
     * materialises the profile row, records a Subscription + Payment, deletes
     * the pending_signups row) but skips PayPal verification — the
     * subscription's providerTransactionId is a synthetic value tagged with
     * the mobile platform so we can audit later.
     *
     * Body: { token, planType: "MONTHLY"|"ANNUAL", platform: "apple_pay" | "google_pay" }
     */
    @PostMapping("/skip-payment")
    @Transactional
    public ResponseEntity<Map<String, Object>> skipPayment(@RequestBody Map<String, String> body) {
        // Master kill-switch — production sets signup.allow-skip-payment=false
        // so this endpoint becomes inert and nobody can create a paid
        // account without actually paying.
        if (!allowSkipPayment) {
            throw new BadRequestException(
                "Payment cannot be skipped. Please complete the PayPal flow.");
        }
        String token = body.get("token");
        String planType = body.get("planType");
        String platform = body.getOrDefault("platform", "mobile_dev");
        if (token == null || token.isBlank()) {
            throw new BadRequestException("token is required");
        }

        // Single path: pending_signups token. UUID-shaped tokens are from the
        // legacy auth-user flow; reject them.
        if (looksLikeUuid(token)) {
            throw new BadRequestException(
                "This signup link is from an older flow. Please sign up again.");
        }

        Optional<PendingSignup> psOpt = pendingSignupRepository.findByToken(token);
        if (psOpt.isEmpty()) {
            return ResponseEntity.ok(Map.of(
                "ok", true,
                "alreadyCompleted", true,
                "message", "Your account has already been created. Please sign in."
            ));
        }
        PendingSignup ps = psOpt.get();
        if (ps.getUserType() == UserType.STUDENT) {
            throw new BadRequestException("Students do not pay.");
        }
        if (Boolean.FALSE.equals(ps.getEmailConfirmed())) {
            throw new BadRequestException("Email not confirmed yet.");
        }
        if (planType != null && !planType.isBlank()) {
            ps.setPlanType(planType.toUpperCase());
            pendingSignupRepository.save(ps);
        }
        Map<String, Object> result = paymentService.completePendingSignupSkipPayment(
            ps.getId(), platform, planType);
        return ResponseEntity.ok(result);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private static String randomToken() {
        // 22 alphanumeric chars from a UUID — safe in URLs, plenty random.
        return UUID.randomUUID().toString().replace("-", "");
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    private static String strLower(Object o) {
        String s = str(o);
        return s == null ? null : s.trim().toLowerCase();
    }

    /**
     * Return a frontend URL that is reachable from the device that just
     * made the API call.
     *
     * <p>Why this exists: the configured {@code app.frontend-url}
     * defaults to {@code http://localhost:8081} for laptop dev, and
     * {@code localhost} on a phone resolves to the phone itself —
     * the user's screenshot of {@code http://localhost:8081/email/confirm?token=…}
     * arrived in the inbox unusable.
     *
     * <p>Strategy:
     * <ol>
     *   <li>If the configured URL doesn't contain {@code localhost} (e.g.
     *       a real production domain, an explicit LAN IP), use it as-is.</li>
     *   <li>If it does, swap the host for whatever the current HTTP
     *       request used to reach this backend — that's by definition a
     *       hostname/IP the caller can already reach. Keep the configured
     *       port (8081 by default) since the frontend usually runs on a
     *       different port than the backend (8080).</li>
     * </ol>
     *
     * Net result: the dev keeps using {@code FRONTEND_URL=http://localhost:8081}
     * locally and the phone gets a URL like
     * {@code http://172.20.10.2:8081/email/confirm?token=…} that it can
     * actually open.
     */
    private String effectiveFrontendUrl(HttpServletRequest req) {
        String configured = frontendUrl == null ? "" : frontendUrl.trim();
        if (configured.isEmpty()) configured = "http://localhost:8081";
        if (!configured.toLowerCase().contains("localhost")) return configured;
        if (req == null) return configured;
        String callerHost = req.getServerName();
        if (callerHost == null || callerHost.isBlank()
            || callerHost.equalsIgnoreCase("localhost")
            || callerHost.equalsIgnoreCase("127.0.0.1")) {
            return configured;
        }
        int port = 8081;
        try {
            java.net.URI u = java.net.URI.create(configured);
            if (u.getPort() > 0) port = u.getPort();
        } catch (Exception ignore) { /* keep default 8081 */ }
        String scheme = configured.toLowerCase().startsWith("https") ? "https" : "http";
        return scheme + "://" + callerHost + ":" + port;
    }

    /**
     * Best-guess client IP for rate-limiting. Respects the common
     * proxy header {@code X-Forwarded-For} when present (Cloudflare /
     * Nginx / load balancer sets this), otherwise falls back to the
     * remote socket address. We only use the first comma-separated
     * hop so a forged trailing IP can't fool the limiter.
     */
    private static String clientIp(HttpServletRequest req) {
        if (req == null) return "unknown";
        String xff = req.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            int comma = xff.indexOf(',');
            return (comma > 0 ? xff.substring(0, comma) : xff).trim();
        }
        String real = req.getHeader("X-Real-IP");
        if (real != null && !real.isBlank()) return real.trim();
        return req.getRemoteAddr();
    }

    /**
     * Validate password strength, mirroring {@code lib/validation.ts}
     * {@code checkPassword} on the frontend.
     *
     * <p>Returns {@code null} when the password passes; otherwise returns
     * the human-readable error to surface to the API caller. Rules:
     * <ul>
     *   <li>Required (non-empty)</li>
     *   <li>8-72 characters (Supabase Auth's own max is 72)</li>
     *   <li>At least one uppercase letter</li>
     *   <li>At least one special character</li>
     *   <li>No whitespace anywhere</li>
     * </ul>
     */
    private static String checkPasswordStrength(String password) {
        if (password == null || password.isEmpty()) {
            return "Please choose a password.";
        }
        if (password.length() < 8) {
            return "Password must be at least 8 characters.";
        }
        if (password.length() > 72) {
            return "Password is too long (max 72 characters).";
        }
        boolean hasUpper = false, hasSpecial = false, hasSpace = false;
        // Mirror SPECIAL_CHARS from lib/validation.ts; deliberately
        // generous so users who learned the frontend rules don't get
        // a surprise rejection on the API.
        String specials = "!@#$%^&*(),.?\":{}|<>[]\\/+=_-`~;'";
        for (int i = 0; i < password.length(); i++) {
            char c = password.charAt(i);
            if (Character.isWhitespace(c)) { hasSpace = true; break; }
            if (Character.isUpperCase(c)) hasUpper = true;
            if (specials.indexOf(c) >= 0) hasSpecial = true;
        }
        if (hasSpace) return "Password cannot contain spaces.";
        if (!hasUpper) return "Password must include at least 1 uppercase letter.";
        if (!hasSpecial) return "Password must include at least 1 special character (! @ # $ % …).";
        return null;
    }
}
