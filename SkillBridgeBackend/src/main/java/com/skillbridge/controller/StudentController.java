package com.skillbridge.controller;

import com.skillbridge.component.UserTypeResolver;
import com.skillbridge.dto.request.CreateStudentRequest;
import com.skillbridge.dto.request.RenewAcademicRequest;
import com.skillbridge.dto.request.UpdateStudentRequest;
import com.skillbridge.dto.request.UpdateProfileVisibilityRequest;
import com.skillbridge.dto.request.UpgradeToPaidRequest;
import com.skillbridge.dto.response.SkillResponse;
import com.skillbridge.dto.response.StudentPublicResponse;
import com.skillbridge.dto.response.StudentResponse;
import com.skillbridge.service.SkillService;
import com.skillbridge.service.StudentService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * REST controller for student profile and skill endpoints.
 *
 * How to get current user UUID in each method:
 *   UUID userId = (UUID) authentication.getPrincipal();
 *   (Set by JwtAuthFilter from the JWT sub claim)
 *
 * user_type for students is always "student" — no need for a header.
 *
 * Add @RequestMapping("/api/students") at class level.
 */

@RestController
@RequestMapping("/api/students")
@RequiredArgsConstructor
public class StudentController {

    private final StudentService studentService;
    private final SkillService skillService;
    private final UserTypeResolver userTypeResolver;

    /**
     * POST /api/students
     * Create student profile after Supabase sign-up.
     * No auth required (user just signed up, token is valid but no profile yet).
     * Returns 201 Created with StudentResponse.
     */
    @PostMapping
    public ResponseEntity<StudentResponse> createStudent(
            @Valid @RequestBody CreateStudentRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(studentService.createStudent(request, userId));
    }

    /**
     * GET /api/students/me
     * Get current student's own full profile.
     * Returns 200 with StudentResponse.
     */
    @GetMapping("/me")
    public ResponseEntity<StudentResponse> getMyProfile(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(studentService.getMyProfile(userId));
    }

    /**
     * PUT /api/students/me
     * Update current student's profile (patch-style — only non-null fields updated).
     * Returns 200 with updated StudentResponse.
     */
    @PutMapping("/me")
    public ResponseEntity<StudentResponse> updateMyProfile(
            @Valid @RequestBody UpdateStudentRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(studentService.updateMyProfile(userId, request));
    }

    /**
     * PUT /api/students/me/visibility
     * Update privacy settings. All fields optional (patch-style).
     * Returns 204 No Content.
     */
    @PutMapping("/me/visibility")
    public ResponseEntity<Void> updateProfileVisibility(
            @Valid @RequestBody UpdateProfileVisibilityRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        studentService.updateProfileVisibility(userId, request);
        return ResponseEntity.noContent().build();
    }

    /**
     * GET /api/students/me/visibility
     * Read the current student's privacy settings so the edit-profile page
     * can pre-fill the toggles. Defaults all fields to false when no row
     * exists yet (i.e. nothing hidden).
     */
    @GetMapping("/me/visibility")
    public ResponseEntity<java.util.Map<String, Boolean>> getProfileVisibility(
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(studentService.getProfileVisibility(userId));
    }

    /**
     * GET /api/students/{id}/public
     * Get public profile of a student. Respects privacy settings.
     * requesterId and requesterType come from JWT (null if guest).
     * Returns 200 with StudentPublicResponse, or 403 if hidden from this viewer.
     */
    @GetMapping("/{id}/public")
    public ResponseEntity<StudentPublicResponse> getPublicProfile(
            @PathVariable UUID id,
            Authentication authentication) {
        // Spring Security still installs an AnonymousAuthenticationToken on
        // permitAll endpoints — its principal is the String "anonymousUser",
        // which would CCE on `(UUID) ...`. Pattern-match on UUID explicitly
        // so anonymous requests just see `requesterId = null`.
        UUID requesterId = (authentication != null
                            && authentication.getPrincipal() instanceof UUID u)
            ? u : null;
        String requesterType = userTypeResolver.resolveUserType(requesterId);
        return ResponseEntity.ok(studentService.getPublicProfile(id, requesterId, requesterType));
    }

    /**
     * GET /api/students/public?search=name
     * Public listing for guest / cross-role search. Excludes students who
     * hid their profile from the requesting role (or from guests when there
     * is no authentication).
     */
    @GetMapping("/public")
    public ResponseEntity<List<StudentPublicResponse>> listPublic(
            @RequestParam(required = false) String search,
            Authentication authentication) {
        UUID requesterId = (authentication != null
                            && authentication.getPrincipal() instanceof UUID u)
            ? u : null;
        String requesterType = userTypeResolver.resolveUserType(requesterId);
        return ResponseEntity.ok(studentService.listPublic(search, requesterId, requesterType));
    }

    /**
     * DELETE /api/students/me
     * Delete own student account (from our DB + Supabase auth.users).
     * Returns 204 No Content.
     */
    @DeleteMapping("/me")
    public ResponseEntity<Void> deleteAccount(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        studentService.deleteAccount(userId);
        return ResponseEntity.noContent().build();
    }

    /**
     * GET /api/students/me/skills
     * Get all skills on the current student's profile.
     * Returns 200 with List<SkillResponse>.
     */
    @GetMapping("/me/skills")
    public ResponseEntity<List<SkillResponse>> getMySkills(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(skillService.getUserSkills(userId, "student"));
    }

    /**
     * POST /api/students/me/skills
     * Add a skill to the student's profile. Body: { "skillId": 5 }
     * Returns 201 Created with SkillResponse.
     */
    @PostMapping("/me/skills")
    public ResponseEntity<SkillResponse> addSkill(
            @RequestBody(required = false) java.util.Map<String, Integer> body,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        Integer skillId = (body == null) ? null : body.get("skillId");
        if (skillId == null) {
            throw new com.skillbridge.exception.BadRequestException("skillId is required");
        }
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(skillService.addSkillToUser(userId, "student", skillId));
    }

    /**
     * DELETE /api/students/me/skills/{skillId}
     * Remove a skill from the student's profile.
     * Returns 204 No Content.
     */
    @DeleteMapping("/me/skills/{skillId}")
    public ResponseEntity<Void> removeSkill(
            @PathVariable Integer skillId,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        skillService.removeSkillFromUser(userId, "student", skillId);
        return ResponseEntity.noContent().build();
    }

    /**
     * PUT /api/students/me/renew-academic
     * Submit a new student card to renew academic status. Resets to PENDING for re-approval.
     * Returns 200 with updated StudentResponse.
     */
    @PutMapping("/me/renew-academic")
    public ResponseEntity<StudentResponse> renewAcademicStatus(
            @Valid @RequestBody RenewAcademicRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(studentService.renewAcademicStatus(userId, request));
    }

    /**
     * POST /api/students/me/upgrade-to-paid
     * Request upgrade from student to paid account type. Directs frontend to payment flow.
     * Returns 200 with redirect info.
     */
    @PostMapping("/me/upgrade-to-paid")
    public ResponseEntity<Map<String, String>> upgradeToPaid(
            @Valid @RequestBody UpgradeToPaidRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(studentService.upgradeToPaid(userId, request));
    }

    /**
     * POST /api/students/me/upgrade — alias used by frontend (maps to upgrade-to-paid)
     */
    @PostMapping("/me/upgrade")
    public ResponseEntity<Map<String, String>> upgradeToPaidAlias(
            @Valid @RequestBody UpgradeToPaidRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(studentService.upgradeToPaid(userId, request));
    }

    /**
     * POST /api/students/me/renew — alias used by frontend (maps to PUT renew-academic)
     * Frontend uses POST /me/renew, backend originally has PUT /me/renew-academic.
     */
    @PostMapping("/me/renew")
    public ResponseEntity<StudentResponse> renewAcademicStatusAlias(
            @Valid @RequestBody RenewAcademicRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(studentService.renewAcademicStatus(userId, request));
    }
}
