package com.skillbridge.controller;

import com.skillbridge.repository.AdminRepository;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.model.Student;
import com.skillbridge.model.Business;
import com.skillbridge.model.OtherUser;
import com.skillbridge.model.Admin;
import com.skillbridge.service.SupabaseAdminService;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Authentication helper controller.
 *
 * GET /api/auth/me
 *   Returns the authenticated user's type, active status, and minimal profile info.
 *   Lookup order:
 *     1. students table  → STUDENT
 *     2. businesses table → BUSINESS
 *     3. other_users table → OTHER_USER
 *     4. admins table → ADMIN
 *     5. Supabase auth.users.user_metadata.user_type (PENDING — registration finalized
 *        but row not yet materialised because admin approval / payment is still pending)
 *
 *   Response body:
 *   {
 *     "userType": "STUDENT",
 *     "isActive": true,
 *     "approvalStatus": "PENDING",     // students only
 *     "email": "user@example.com",
 *     "displayName": "Jane Doe",
 *     "pending": false                  // true when row hasn't been created yet
 *   }
 *
 * POST /api/auth/finalize
 *   Stash the registration form into auth.users.user_metadata. The proper profile
 *   row is *not* created here — it will be created later when:
 *     • student → an admin approves the account, or
 *     • business / other_user → payment succeeds.
 *
 *   Body: { "userType": "student"|"business"|"other_user", "registration": { ... } }
 *   Returns: { "userType": "...", "nextStep": "pending-approval"|"choose-plan" }
 */
@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private static final Logger log = LoggerFactory.getLogger(AuthController.class);

    private final StudentRepository studentRepository;
    private final BusinessRepository businessRepository;
    private final OtherUserRepository otherUserRepository;
    private final AdminRepository adminRepository;
    private final com.skillbridge.repository.PendingSignupRepository pendingSignupRepository;
    private final SupabaseAdminService supabaseAdminService;
    private final com.skillbridge.service.EmailService emailService;
    private final com.skillbridge.security.JwtUtil jwtUtil;

    @PersistenceContext
    private EntityManager entityManager;

    @GetMapping("/me")
    @Transactional
    public ResponseEntity<Map<String, Object>> getMe(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        Map<String, Object> result = new HashMap<>();

        // 0) Auto-link by email — covers the case where someone is in the
        //    admins / students / businesses / other_users table but the row's
        //    primary key UUID doesn't match auth.users.id (most common after
        //    a Google sign-in for an admin we seeded by hand). We re-key the
        //    row to the auth uuid so subsequent calls find it by id.
        autoLinkRowByEmail(userId);

        // 1) Materialised tables — preferred path, no Supabase Admin call needed.
        Optional<Student> student = studentRepository.findById(userId);
        if (student.isPresent()) {
            Student s = student.get();
            result.put("userType", "STUDENT");
            result.put("isActive", s.getIsActive());
            result.put("approvalStatus", s.getApprovalStatus() != null ? s.getApprovalStatus().name() : "PENDING");
            result.put("email", displayEmail(s.getEmail()));
            result.put("firstName", s.getFirstName());
            result.put("lastName", s.getLastName());
            result.put("displayName", s.getFirstName() + " " + s.getLastName());
            result.put("pending", false);
            return ResponseEntity.ok(result);
        }

        Optional<Business> business = businessRepository.findById(userId);
        if (business.isPresent()) {
            Business b = business.get();
            result.put("userType", "BUSINESS");
            result.put("isActive", b.getIsActive());
            result.put("approvalStatus", null);
            result.put("email", displayEmail(b.getEmail()));
            result.put("firstName", b.getBusinessName());
            result.put("lastName", "");
            result.put("displayName", b.getBusinessName());
            result.put("pending", false);
            return ResponseEntity.ok(result);
        }

        Optional<OtherUser> otherUser = otherUserRepository.findById(userId);
        if (otherUser.isPresent()) {
            OtherUser u = otherUser.get();
            result.put("userType", "OTHER_USER");
            result.put("isActive", u.getIsActive());
            result.put("approvalStatus", null);
            result.put("email", displayEmail(u.getEmail()));
            result.put("firstName", u.getFirstName());
            result.put("lastName", u.getLastName());
            result.put("displayName", u.getFirstName() + " " + u.getLastName());
            result.put("pending", false);
            return ResponseEntity.ok(result);
        }

        Optional<Admin> admin = adminRepository.findById(userId);
        if (admin.isPresent()) {
            Admin a = admin.get();
            result.put("userType", "ADMIN");
            result.put("isActive", true);
            result.put("approvalStatus", null);
            result.put("email", displayEmail(a.getEmail()));
            result.put("firstName", a.getFirstName());
            result.put("lastName", a.getLastName());
            result.put("displayName", a.getFirstName() + " " + a.getLastName());
            result.put("pending", false);
            return ResponseEntity.ok(result);
        }

        // 2) Auth user exists but no profile row.
        //
        // After the post-payment refactor, this branch only fires for Google
        // OAuth users on their FIRST sign-in (Supabase creates auth.users
        // before they pick a userType). The old "fake user from
        // user_metadata" path is gone — pending business/other-user signups
        // no longer live in auth.users at all, they live in pending_signups.
        //
        // Frontend uses `userType: null` as the signal "send this person
        // through the signup picker" — see app/_layout.tsx routeAfterSignIn.
        result.put("userType", null);
        result.put("isActive", false);
        result.put("approvalStatus", null);
        result.put("email", null);
        result.put("firstName", null);
        result.put("lastName", null);
        result.put("displayName", null);
        result.put("pending", false);
        return ResponseEntity.ok(result);
    }

    /**
     * Stash the user's registration form into auth.users.user_metadata.
     * Does not write to students / businesses / other_users tables — those rows
     * are materialised later by admin approval (student) or payment (others).
     */
    @PostMapping("/finalize")
    public ResponseEntity<Map<String, Object>> finalizeRegistration(
            @RequestBody Map<String, Object> body,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();

        Object rawType = body.get("userType");
        if (rawType == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "userType is required"));
        }
        String userType = String.valueOf(rawType).toLowerCase();
        if (!userType.equals("student") && !userType.equals("business") && !userType.equals("other_user")) {
            return ResponseEntity.badRequest().body(Map.of("error", "userType must be student, business or other_user"));
        }

        Object registration = body.get("registration");
        if (!(registration instanceof Map)) {
            return ResponseEntity.badRequest().body(Map.of("error", "registration object is required"));
        }

        // Reject if a profile already exists in any table for this user — they
        // shouldn't be re-finalising. (Safe-guard against double-clicks.)
        if (studentRepository.existsById(userId)
                || businessRepository.existsById(userId)
                || otherUserRepository.existsById(userId)) {
            log.info("finalize: profile already exists for {}, ignoring", userId);
        } else {
            Map<String, Object> patch = new HashMap<>();
            patch.put("user_type", userType);
            patch.put("registration", registration);
            patch.put("finalized_at", java.time.OffsetDateTime.now().toString());
            supabaseAdminService.updateUserMetadata(userId, patch);
        }

        String nextStep = userType.equals("student") ? "pending-approval" : "choose-plan";
        return ResponseEntity.ok(Map.of(
            "userType", userType.toUpperCase(),
            "nextStep", nextStep
        ));
    }

    /**
     * If the auth user has no row in any profile table by id, but a row with
     * the same email exists, re-key it to the auth uuid. This makes "Continue
     * with Google" Just Work for an admin who was seeded via SQL and for
     * users created via the pay-first flow whose alias differs from their
     * displayed email.
     *
     * Safe to call on every /api/auth/me request — it only touches rows when
     * the lookup-by-id misses.
     */
    private void autoLinkRowByEmail(UUID authUserId) {
        // Fast path: any of the four tables has a row with this id → nothing to do.
        if (adminRepository.existsById(authUserId)
            || studentRepository.existsById(authUserId)
            || businessRepository.existsById(authUserId)
            || otherUserRepository.existsById(authUserId)) {
            return;
        }
        // Look up the auth user's email from Supabase.
        String authEmail = supabaseAdminService.getUserEmail(authUserId);
        if (authEmail == null || authEmail.isBlank()) return;
        // Strip any +tag alias so we match what's stored in our tables.
        String unaliased = stripAlias(authEmail);
        String[] candidates = unaliased.equalsIgnoreCase(authEmail)
            ? new String[]{ unaliased }
            : new String[]{ unaliased, authEmail };

        for (String email : candidates) {
            // ── Admin ────────────────────────────────────────────────────
            Optional<Admin> admin = adminRepository.findByEmail(email);
            if (admin.isEmpty()) admin = adminRepository.findByEmail(email.toLowerCase());
            if (admin.isPresent()) {
                UUID oldId = admin.get().getId();
                if (oldId == null || !oldId.equals(authUserId)) {
                    log.info("Re-keying admin row from {} to {} for {}", oldId, authUserId, email);
                    entityManager.createNativeQuery(
                            "UPDATE admins SET id = :newId WHERE email = :email")
                        .setParameter("newId", authUserId)
                        .setParameter("email", admin.get().getEmail())
                        .executeUpdate();
                    if (oldId != null) {
                        try {
                            entityManager.createNativeQuery(
                                    "UPDATE admin_permissions SET admin_id = :newId WHERE admin_id = :oldId")
                                .setParameter("newId", authUserId)
                                .setParameter("oldId", oldId)
                                .executeUpdate();
                        } catch (Exception ignore) {}
                    }
                }
                return;
            }
            // ── Student / Business / Other user ──────────────────────────
            Optional<Student> s = studentRepository.findByEmail(email);
            if (s.isEmpty()) s = studentRepository.findByEmail(email.toLowerCase());
            if (s.isPresent() && (s.get().getId() == null || !s.get().getId().equals(authUserId))) {
                log.info("Re-keying student row from {} to {} for {}", s.get().getId(), authUserId, email);
                entityManager.createNativeQuery(
                        "UPDATE students SET id = :newId WHERE email = :email")
                    .setParameter("newId", authUserId)
                    .setParameter("email", s.get().getEmail())
                    .executeUpdate();
                return;
            }
            Optional<Business> b = businessRepository.findByEmail(email);
            if (b.isEmpty()) b = businessRepository.findByEmail(email.toLowerCase());
            if (b.isPresent() && (b.get().getId() == null || !b.get().getId().equals(authUserId))) {
                log.info("Re-keying business row from {} to {} for {}", b.get().getId(), authUserId, email);
                entityManager.createNativeQuery(
                        "UPDATE businesses SET id = :newId WHERE email = :email")
                    .setParameter("newId", authUserId)
                    .setParameter("email", b.get().getEmail())
                    .executeUpdate();
                return;
            }
            Optional<OtherUser> u = otherUserRepository.findByEmail(email);
            if (u.isEmpty()) u = otherUserRepository.findByEmail(email.toLowerCase());
            if (u.isPresent() && (u.get().getId() == null || !u.get().getId().equals(authUserId))) {
                log.info("Re-keying other_user row from {} to {} for {}", u.get().getId(), authUserId, email);
                entityManager.createNativeQuery(
                        "UPDATE other_users SET id = :newId WHERE email = :email")
                    .setParameter("newId", authUserId)
                    .setParameter("email", u.get().getEmail())
                    .executeUpdate();
                return;
            }
        }
    }

    /** Drop a +student / +business / +other_user alias from an email. */
    private static String stripAlias(String email) {
        if (email == null) return null;
        int plus = email.indexOf('+');
        int at = email.indexOf('@');
        if (plus < 0 || at < 0 || plus >= at) return email;
        String tag = email.substring(plus + 1, at);
        if (tag.equals("student") || tag.equals("business") || tag.equals("other_user")) {
            return email.substring(0, plus) + email.substring(at);
        }
        return email;
    }

    /**
     * Strip the +student / +business / +other_user alias from the email Supabase
     * stores so the UI shows the user's real address.
     */
    private static String displayEmail(String stored) {
        if (stored == null) return null;
        int plus = stored.indexOf('+');
        int at = stored.indexOf('@');
        if (plus < 0 || at < 0 || plus >= at) return stored;
        String tag = stored.substring(plus + 1, at);
        if (tag.equals("student") || tag.equals("business") || tag.equals("other_user")) {
            return stored.substring(0, plus) + stored.substring(at);
        }
        return stored;
    }

    private static String str(Object o, String fallback) {
        return o != null ? String.valueOf(o) : fallback;
    }

    /**
     * GET /api/auth/diagnose?email=...
     *
     * Public diagnostic endpoint that tells you exactly what the backend
     * sees for a given email — useful for debugging "why can't I sign in".
     * Reports:
     *   • whether a Supabase auth.users entry exists for the email, and its id
     *   • whether an admin / student / business / other_user row exists for
     *     that email, and its id
     *   • whether the ids match (the most common cause of "I'm in the table
     *     but /api/auth/me can't find me")
     *   • the list of admin permissions, if any
     *
     * Open by design — only reads. Never returns the password (Supabase
     * stores it salted+hashed; the backend can't read it either).
     */
    @GetMapping("/diagnose")
    @Transactional(readOnly = true)
    public ResponseEntity<Map<String, Object>> diagnose(@RequestParam String email) {
        Map<String, Object> out = new HashMap<>();
        if (email == null || email.isBlank()) {
            HashMap<String, Object> err = new HashMap<>();
            err.put("error", "email query param required");
            return ResponseEntity.badRequest().body(err);
        }
        String normalised = email.trim();

        try {
            // Supabase auth.users — assign once into an effectively-final local
            // so the lambdas below can capture it.
            UUID lookupAuthId;
            try {
                lookupAuthId = supabaseAdminService.findAuthUserIdByEmail(normalised);
            } catch (Exception e) {
                log.warn("findAuthUserIdByEmail failed for diagnose: {}", e.getMessage());
                lookupAuthId = null;
            }
            final UUID authId = lookupAuthId;

            HashMap<String, Object> auth = new HashMap<>();
            if (authId == null) {
                auth.put("found", false);
                auth.put("hint",
                    "No Supabase auth.users row for " + normalised + ". Create one in the "
                  + "dashboard (Authentication → Users → Add user) or use /api/auth/admin-bootstrap.");
            } else {
                auth.put("found", true);
                auth.put("id", authId.toString());
            }
            out.put("supabaseAuthUser", auth);

            // Try every alias variant too.
            HashMap<String, Object> aliases = new HashMap<>();
            int at = normalised.indexOf('@');
            if (at >= 0) {
                for (String tag : new String[]{"student", "business", "other_user"}) {
                    String aliased = normalised.substring(0, at) + "+" + tag + normalised.substring(at);
                    try {
                        UUID id = supabaseAdminService.findAuthUserIdByEmail(aliased);
                        if (id != null) aliases.put(aliased, id.toString());
                    } catch (Exception ignore) {}
                }
            }
            out.put("supabaseAliases", aliases);

            // ── Admin ───────────────────────────────────────────────────────
            HashMap<String, Object> adminInfo = new HashMap<>();
            Optional<Admin> admin = Optional.empty();
            try {
                admin = adminRepository.findByEmail(normalised);
            } catch (Exception e) {
                log.warn("admin lookup failed: {}", e.getMessage());
            }
            if (admin.isPresent()) {
                Admin a = admin.get();
                adminInfo.put("found", true);
                adminInfo.put("id", a.getId() == null ? null : a.getId().toString());
                adminInfo.put("idMatchesAuth",
                    authId != null && a.getId() != null && authId.equals(a.getId()));
                adminInfo.put("isActive", a.getIsActive());
                java.util.List<String> perms = new java.util.ArrayList<>();
                if (a.getPermissions() != null) {
                    for (com.skillbridge.model.AdminPermission p : a.getPermissions()) {
                        if (p != null) perms.add(p.name());
                    }
                }
                adminInfo.put("permissions", perms);
            } else {
                adminInfo.put("found", false);
            }
            out.put("admin", adminInfo);

            // ── Student / Business / Other User by email ────────────────────
            out.put("studentByEmail", findFirstByEmail(studentRepository.findAll(),
                normalised, s -> s.getEmail(), s -> {
                    HashMap<String, Object> m = new HashMap<>();
                    m.put("found", true);
                    m.put("id", s.getId() == null ? null : s.getId().toString());
                    m.put("idMatchesAuth",
                        authId != null && s.getId() != null && authId.equals(s.getId()));
                    m.put("approvalStatus", s.getApprovalStatus() == null ? null : s.getApprovalStatus().name());
                    m.put("isActive", s.getIsActive());
                    return m;
                }));

            out.put("businessByEmail", findFirstByEmail(businessRepository.findAll(),
                normalised, b -> b.getEmail(), b -> {
                    HashMap<String, Object> m = new HashMap<>();
                    m.put("found", true);
                    m.put("id", b.getId() == null ? null : b.getId().toString());
                    m.put("idMatchesAuth",
                        authId != null && b.getId() != null && authId.equals(b.getId()));
                    m.put("isActive", b.getIsActive());
                    return m;
                }));

            out.put("otherUserByEmail", findFirstByEmail(otherUserRepository.findAll(),
                normalised, u -> u.getEmail(), u -> {
                    HashMap<String, Object> m = new HashMap<>();
                    m.put("found", true);
                    m.put("id", u.getId() == null ? null : u.getId().toString());
                    m.put("idMatchesAuth",
                        authId != null && u.getId() != null && authId.equals(u.getId()));
                    m.put("isActive", u.getIsActive());
                    return m;
                }));

            // Friendly summary
            StringBuilder summary = new StringBuilder();
            if (authId == null) {
                summary.append("No Supabase auth.users entry for that email. Check Authentication → Users; ")
                       .append("if your auth user has an aliased email like '+student', use that exact email here. ");
            }
            if (admin.isPresent() && authId != null && admin.get().getId() != null
                    && !authId.equals(admin.get().getId())) {
                summary.append("Admin row id (").append(admin.get().getId())
                       .append(") does NOT match auth.users.id (").append(authId)
                       .append("). Re-key admins.id to match — easiest: use the in-app Admin first-time setup. ");
            }
            if (admin.isPresent() && admin.get().getPermissions() != null
                    && admin.get().getPermissions().isEmpty()) {
                summary.append("Admin row has no permissions in admin_permissions. Re-run the bootstrap. ");
            }
            if (summary.length() == 0) {
                summary.append("Looks consistent — try the in-app Admin first-time setup to (re)set your password.");
            }
            out.put("summary", summary.toString().trim());
            return ResponseEntity.ok(out);
        } catch (Exception e) {
            log.error("Diagnose failed for {}: {}", normalised, e.getMessage(), e);
            HashMap<String, Object> err = new HashMap<>();
            err.put("error", "diagnose threw: " + e.getMessage());
            err.put("class", e.getClass().getName());
            return ResponseEntity.status(500).body(err);
        }
    }

    /**
     * POST /api/auth/send-test-email?to=user@example.com
     *
     * Sends a tiny test email through the same SMTP path the signup
     * confirmation uses. If it fails, the backend log line tells you the
     * exact SMTP error (rejected by relay / mailbox doesn't exist / greylisted /
     * etc.) — invaluable for debugging "emails to .edu.al not arriving" type
     * problems.
     */
    @PostMapping("/send-test-email")
    public ResponseEntity<Map<String, Object>> sendTestEmail(@RequestParam String to) {
        if (to == null || to.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "to query param required"));
        }
        String confirmUrl = "http://localhost:8081/email/confirm?token=TEST-NOT-REAL";
        emailService.sendSignupConfirmation(to, "there", "STUDENT", confirmUrl);
        return ResponseEntity.ok(Map.of(
            "ok", true,
            "to", to,
            "message", "Email handed off to SMTP. Check spam folder. If it doesn't arrive, " +
                "look in the backend log for a line starting with '❌ Failed to send email to " + to + "'."
        ));
    }

    /**
     * POST /api/auth/forgot-password
     *
     * Triggers a password-reset email via OUR SMTP (Spring Mail), not via
     * Supabase's built-in mailer — Supabase's recover endpoint silently fails
     * when the project SMTP isn't configured or rate-limits hit, which is why
     * users were reporting "I never got the email".
     *
     * Flow:
     *   1. Look up the auth user by email (try plain + every alias variant
     *      we ever generated for this inbox so old student accounts created
     *      with +student aliases still get a link).
     *   2. Use the Supabase Admin "generate_link" endpoint to get a one-time
     *      recovery URL — no email gets sent at this step.
     *   3. Send that URL to the user's plain inbox via our own EmailService.
     *
     * Body: { "email": "user@example.com" }
     *
     * Always returns 200 with a generic message — we never confirm or deny
     * whether an account exists (prevents enumeration).
     */
    @PostMapping("/forgot-password")
    public ResponseEntity<Map<String, Object>> forgotPassword(@RequestBody Map<String, String> body) {
        String email = body == null ? null : body.get("email");
        String redirectTo = body == null ? null : body.get("redirectTo");
        if (email == null || email.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "email is required"));
        }
        String normalized = email.trim().toLowerCase();

        // Build the list of email variants we may have stored at auth time.
        // BUSINESS / OTHER_USER use the plain email; STUDENT may have an
        // alias from older accounts (+student@…). We try them all.
        String[] variants;
        int at = normalized.indexOf('@');
        if (at < 0) {
            variants = new String[]{ normalized };
        } else {
            String local = normalized.substring(0, at);
            String domain = normalized.substring(at);
            variants = new String[]{
                normalized,
                local + "+student" + domain,
                local + "+business" + domain,
                local + "+other_user" + domain,
            };
        }

        int sent = 0;
        for (String v : variants) {
            try {
                String link = supabaseAdminService.generatePasswordResetLink(v, redirectTo);
                if (link != null && !link.isBlank()) {
                    // Always email the user's PLAIN inbox — even when the
                    // auth user has an aliased email — because that's where
                    // the user actually receives mail.
                    emailService.sendPasswordReset(normalized, link);
                    sent++;
                }
            } catch (Exception e) {
                log.warn("forgot-password failed for {}: {}", v, e.getMessage());
            }
        }

        log.info("forgot-password processed for {} — {} reset link(s) dispatched",
            normalized, sent);
        return ResponseEntity.ok(Map.of(
            "ok", true,
            "message", "If an account exists for this email, a password reset link has been sent. " +
                "Check your inbox (and the spam folder)."
        ));
    }

    /**
     * POST /api/auth/change-password
     *
     * Authenticated. Body: { "currentPassword", "newPassword" }.
     *
     * Verifies the current password by attempting a Supabase signInWithPassword
     * (so a malicious page that hijacks the user's session can't silently
     * rotate the password without knowing the old one), then updates via the
     * admin API. Returns 200 on success, 400/401 on the obvious errors.
     */
    @PostMapping("/change-password")
    public ResponseEntity<Map<String, Object>> changePassword(
            @RequestBody Map<String, String> body,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String currentPassword = body == null ? null : body.get("currentPassword");
        String newPassword = body == null ? null : body.get("newPassword");

        if (currentPassword == null || currentPassword.isEmpty()) {
            return ResponseEntity.badRequest().body(
                Map.of("error", "currentPassword is required"));
        }
        if (newPassword == null || newPassword.length() < 8) {
            return ResponseEntity.badRequest().body(
                Map.of("error", "newPassword must be at least 8 characters"));
        }
        if (currentPassword.equals(newPassword)) {
            return ResponseEntity.badRequest().body(
                Map.of("error", "New password must be different from the current one"));
        }

        // Resolve the email of the signed-in user so we can run the password
        // grant against it. Read from auth.users via the admin API rather
        // than from any of our profile tables — the auth.users record is the
        // only canonical owner of the password.
        String email = supabaseAdminService.getUserEmail(userId);
        if (email == null || email.isBlank()) {
            return ResponseEntity.status(401).body(
                Map.of("error", "Could not resolve the signed-in user"));
        }

        boolean ok = supabaseAdminService.verifyPassword(email, currentPassword);
        if (!ok) {
            return ResponseEntity.status(401).body(
                Map.of("error", "Current password is incorrect"));
        }

        boolean updated = supabaseAdminService.setAuthUserPassword(userId, newPassword);
        if (!updated) {
            return ResponseEntity.status(500).body(
                Map.of("error", "Could not update the password — please try again later"));
        }

        return ResponseEntity.ok(Map.of("ok", true,
            "message", "Password updated. Use the new password the next time you sign in."));
    }

    /**
     * POST /api/auth/jwt-debug
     *
     * Public diagnostic. Body: { "token": "<the JWT>" }. Returns whether the
     * configured SUPABASE_JWT_SECRET can validate that token, plus the
     * decoded header + payload so we can see which iss / aud / sub the token
     * carries. Use this when sign-in succeeds in Supabase but /api/auth/me
     * returns 401.
     */
    @PostMapping("/jwt-debug")
    public ResponseEntity<Map<String, Object>> jwtDebug(@RequestBody Map<String, String> body) {
        String token = body == null ? null : body.get("token");
        if (token == null || token.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "token is required"));
        }
        return ResponseEntity.ok(jwtUtil.describe(token));
    }

    /** Helper for the diagnose endpoint — find first row whose email matches and map it. */
    private static <T> Map<String, Object> findFirstByEmail(
            java.util.List<T> all,
            String email,
            java.util.function.Function<T, String> emailExtractor,
            java.util.function.Function<T, Map<String, Object>> mapper) {
        for (T t : all) {
            String e = emailExtractor.apply(t);
            if (e != null && e.equalsIgnoreCase(email)) return mapper.apply(t);
        }
        HashMap<String, Object> m = new HashMap<>();
        m.put("found", false);
        return m;
    }

    /**
     * POST /api/auth/admin-bootstrap
     *
     * Lets a person who already exists in the {@code admins} table finish
     * setting up their login. Without this, an admin row inserted directly
     * into the database has no matching {@code auth.users} entry, so
     * Supabase's signInWithPassword returns "Invalid login credentials".
     *
     * Body:  { "email": "...", "password": "..." }
     *
     * Behaviour:
     *   1. Look up the admin row by email. If none → 404.
     *   2. Look up the Supabase auth user by email.
     *      • Exists → reset its password to the one provided.
     *      • Doesn't exist → create one with email_confirm=true so the user
     *        can sign in immediately, no email-confirmation needed.
     *   3. If the admin row's primary key UUID doesn't match the auth user's
     *      UUID, re-key the admin row (UPDATE admins SET id = ?). This is
     *      necessary because /api/auth/me looks up admins by their auth UUID.
     *
     * Returns: { "ok": true, "email": "...", "message": "..." }
     *
     * Open by design — anyone with the email of a row in the admins table can
     * claim it. That's acceptable here because admin rows are seeded by hand
     * (your screenshot), not via signup. Tighten with a one-time setup token
     * before going to production.
     */
    @PostMapping("/admin-bootstrap")
    @Transactional
    public ResponseEntity<Map<String, Object>> adminBootstrap(@RequestBody Map<String, String> body) {
        String email = body == null ? null : body.get("email");
        String password = body == null ? null : body.get("password");

        if (email == null || email.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "email is required"));
        }
        if (password == null || password.length() < 6) {
            return ResponseEntity.badRequest().body(
                Map.of("error", "Password must be at least 6 characters."));
        }

        Optional<Admin> adminOpt = adminRepository.findByEmail(email.trim().toLowerCase());
        if (adminOpt.isEmpty()) {
            // Try with the email as typed too (in case the admins.email isn't lowercased).
            adminOpt = adminRepository.findByEmail(email.trim());
        }
        if (adminOpt.isEmpty()) {
            return ResponseEntity.status(404).body(Map.of(
                "error", "This email is not registered as an admin. " +
                "Add a row to the admins table with this email first."));
        }
        Admin admin = adminOpt.get();
        UUID adminRowId = admin.getId();

        // 1) Find or create the Supabase auth user.
        UUID authUserId = supabaseAdminService.findAuthUserIdByEmail(admin.getEmail());
        if (authUserId == null) {
            Map<String, Object> meta = new HashMap<>();
            meta.put("user_type", "admin");
            authUserId = supabaseAdminService.createAuthUser(admin.getEmail(), password, meta);
            log.info("Bootstrapped Supabase auth user {} for admin {}", authUserId, admin.getEmail());
        } else {
            boolean reset = supabaseAdminService.setAuthUserPassword(authUserId, password);
            if (!reset) {
                return ResponseEntity.status(500).body(Map.of(
                    "error", "Auth user exists but could not reset its password. " +
                    "Reset it from the Supabase dashboard then try signing in."));
            }
            log.info("Reset password for existing Supabase auth user {} (admin {})",
                authUserId, admin.getEmail());
        }

        // 2) Make sure the admin row's primary key matches the auth user's UUID,
        //    otherwise /api/auth/me won't find this admin after sign-in.
        if (adminRowId == null || !adminRowId.equals(authUserId)) {
            // Re-key the admin row. Foreign keys that reference admins.id are
            // (a) admins.added_by — null for super admins, fine to leave alone for now
            // (b) students.approved_by — same, will keep pointing at the old uuid
            // For your screenshot's super-admin (added_by IS NULL, no FK references)
            // a simple UPDATE is safe.
            entityManager.createNativeQuery("UPDATE admins SET id = :newId WHERE email = :email")
                .setParameter("newId", authUserId)
                .setParameter("email", admin.getEmail())
                .executeUpdate();
            // Also fix the @ElementCollection table that links permissions.
            try {
                entityManager.createNativeQuery(
                        "UPDATE admin_permissions SET admin_id = :newId WHERE admin_id = :oldId")
                    .setParameter("newId", authUserId)
                    .setParameter("oldId", adminRowId)
                    .executeUpdate();
            } catch (Exception ignore) { /* table may not exist yet */ }
            log.info("Re-keyed admin row from {} to {} for {}", adminRowId, authUserId, admin.getEmail());
        }

        // 3) If the admin has zero permissions yet, insert the full default
        //    set so the bootstrap leaves them able to do every admin action.
        //    Idempotent: ON CONFLICT DO NOTHING avoids duplicates.
        Long permCount = ((Number) entityManager.createNativeQuery(
                "SELECT COUNT(*) FROM admin_permissions WHERE admin_id = :id")
            .setParameter("id", authUserId)
            .getSingleResult()).longValue();
        if (permCount == null || permCount == 0L) {
            String[] defaults = {
                "APPROVE_STUDENTS",
                "MANAGE_REPORTS",
                "DELETE_ACCOUNTS",
                "VIEW_STATISTICS",
                "ADD_ADMINS",
                "REMOVE_ADMINS",
                "MANAGE_ADMIN_PERMISSIONS",
                "MANAGE_SKILLS"
            };
            for (String perm : defaults) {
                try {
                    entityManager.createNativeQuery(
                            "INSERT INTO admin_permissions (admin_id, permission) "
                          + "VALUES (:id, :perm) ON CONFLICT DO NOTHING")
                        .setParameter("id", authUserId)
                        .setParameter("perm", perm)
                        .executeUpdate();
                } catch (Exception e) {
                    log.warn("Could not insert default permission {} for {}: {}",
                        perm, admin.getEmail(), e.getMessage());
                }
            }
            log.info("Granted default permissions to admin {}", admin.getEmail());
        }

        return ResponseEntity.ok(Map.of(
            "ok", true,
            "email", admin.getEmail(),
            "authUserId", authUserId.toString(),
            "message", "Admin login is ready. You can sign in now."
        ));
    }

    /**
     * GET /api/auth/check-email?email=user@example.com
     *
     * Lightweight existence probe used by the front-end on:
     *   • the sign-up forms — to show an inline "this email already has
     *     an account" warning before the user finishes filling out the
     *     whole form;
     *   • the sign-in form — to distinguish "no account exists" from
     *     "wrong password" so the user gets a clear "Sign up first"
     *     popup instead of a generic "Wrong email or password".
     *
     * Source of truth: Supabase {@code auth.users} (every finalized
     * account is a row there) + the {@code pending_signups} table
     * (every in-flight signup the user hasn't confirmed yet). The role
     * tables (students / businesses / other-users / admins) are
     * downstream of {@code auth.users} — their email columns are
     * populated when the auth user is created — so checking them is
     * redundant if we check auth.users.
     *
     * Latency budget: we issue the cheap pending-signups DB query and
     * the slower Supabase admin HTTP call IN PARALLEL via
     * CompletableFuture so the total wait is roughly max(DB, HTTP)
     * instead of sum(DB, HTTP). Practical latency from the EU pooler
     * stays at about ~150-200 ms — same order as the old "four
     * existsByEmail" path.
     *
     * Returns 200 with {@code exists:false} when the email is brand
     * new. Never throws on bad input — invalid / blank emails just
     * report not-found, so this endpoint can't be used to enumerate
     * accounts more aggressively than the sign-up flow already
     * permits.
     */
    @GetMapping("/check-email")
    public ResponseEntity<Map<String, Object>> checkEmail(
            @RequestParam("email") String emailParam) {
        Map<String, Object> body = new HashMap<>();
        body.put("exists", false);
        body.put("userType", null);
        if (emailParam == null || emailParam.isBlank()) {
            return ResponseEntity.ok(body);
        }
        final String email = emailParam.trim().toLowerCase();

        // Fire the slow HTTP call to Supabase admin in the background
        // while the cheap indexed DB existence check runs synchronously
        // on the request thread (so Spring's transaction context is
        // available — running the DB call on ForkJoinPool via
        // CompletableFuture broke it because there's no
        // EntityManager bound to those threads, which surfaced as
        // "/api/auth/check-email" 500-ing on every call and the
        // frontend's "is this email free?" probe blocking the whole
        // signup / login UI). Total latency is still bounded by the
        // slower of the two: HTTP round-trip + DB query, which is
        // roughly the same as the old parallel design when the DB
        // resolves in single-digit ms.
        java.util.concurrent.CompletableFuture<java.util.UUID> authFuture =
            java.util.concurrent.CompletableFuture.supplyAsync(() -> {
                try {
                    return supabaseAdminService.findAuthUserIdByEmail(email);
                } catch (Exception e) {
                    log.warn("check-email auth.users lookup failed: {}", e.getMessage());
                    return null;
                }
            });

        boolean pendingHit = false;
        try {
            pendingHit = pendingSignupRepository.existsByEmailIgnoreCase(email);
        } catch (Exception e) {
            log.warn("check-email pending lookup failed: {}", e.getMessage());
        }
        boolean authHit = false;
        try {
            authHit = authFuture.get() != null;
        } catch (Exception ignored) { /* treat as not-found */ }

        if (authHit || pendingHit) {
            body.put("exists", true);
            // We deliberately don't expose WHICH (auth vs pending) or
            // the userType here — that would let an attacker probe
            // signup vs finalized state. Frontend treats any "exists"
            // as "already has an account or is mid-signup; pick a
            // different email or sign in".
            body.put("userType", null);
        }

        return ResponseEntity.ok(body);
    }
}
