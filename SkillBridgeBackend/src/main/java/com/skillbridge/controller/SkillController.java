package com.skillbridge.controller;

import com.skillbridge.service.SkillService;
import com.skillbridge.component.UserTypeResolver;
import com.skillbridge.dto.request.SubmitSkillRequest;
import com.skillbridge.dto.response.SkillResponse;
import com.skillbridge.dto.response.PendingSkillResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * REST controller for the skills master list and user skill submissions.
 * @RequestMapping("/api/skills")
 *
 * PUBLIC ENDPOINTS:
 *   GET /api/skills               → getAllSkills (200) — no auth needed
 *                                   Query param: search (optional string filter)
 *
 * AUTHENTICATED ENDPOINTS:
 *   POST /api/skills              → submitSkillForApproval (201) [alias for /submit]
 *   POST /api/skills/submit       → submitSkillForApproval (201)
 *                                   Body: SubmitSkillRequest { skillName }
 *                                   Extract userId + userType from JWT
 *   GET  /api/skills/my           → getUserSkills (200) — get current user's skills
 *   POST /api/skills/my/{skillId} → addSkillToUser (201)
 *   DELETE /api/skills/my/{skillId} → removeSkillFromUser (204)
 *
 * ADMIN ENDPOINTS (all under /api/admin/skills — in AdminController):
 *   GET    /api/admin/skills/pending     → listPendingSkills
 *   PUT    /api/admin/skills/{id}/approve → approveSkill
 *   PUT    /api/admin/skills/{id}/reject  → rejectSkill
 *   DELETE /api/admin/skills/{id}         → deleteApprovedSkill
 *
 * Admin skill endpoints are in AdminController.
 */

@RestController
@RequestMapping("/api/skills")
@RequiredArgsConstructor
public class SkillController {
    private final SkillService skillService;
    private final UserTypeResolver userTypeResolver;

    /** GET /api/skills?search=... — public, no auth */
    @GetMapping
    public ResponseEntity<List<SkillResponse>> getAllSkills(
            @RequestParam(required = false) String search) {
        return ResponseEntity.ok(skillService.getAllSkills(search));
    }

    /** POST /api/skills — alias used by frontend (same as /submit) */
    @PostMapping
    public ResponseEntity<PendingSkillResponse> submitSkillAlias(
            @Valid @RequestBody SubmitSkillRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(skillService.submitSkillForApproval(request, userId, userType));
    }

    /** POST /api/skills/submit — original endpoint */
    @PostMapping("/submit")
    public ResponseEntity<PendingSkillResponse> submitSkillForApproval(
            @Valid @RequestBody SubmitSkillRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(skillService.submitSkillForApproval(request, userId, userType));
    }

    /** GET /api/skills/my — get all skills on the current user's profile */
    @GetMapping("/my")
    public ResponseEntity<List<SkillResponse>> getMySkills(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.ok(skillService.getUserSkills(userId, userType));
    }

    /**
     * GET /api/skills/my/pending — list the current user's PENDING skill
     * submissions (works for students, other_users AND businesses).
     *
     * Used by the edit-profile + post-job pages to re-render the
     * "Pending approval" chips after a page refresh — without this
     * endpoint they used to reset to an empty list every time the user
     * navigated away and back, which made it look like the
     * submission had been silently dropped.
     */
    @GetMapping("/my/pending")
    public ResponseEntity<List<PendingSkillResponse>> getMyPendingSkills(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(skillService.getMyPendingSkills(userId));
    }

    /** POST /api/skills/my/{skillId} — add a skill to the current user's profile */
    @PostMapping("/my/{skillId}")
    public ResponseEntity<SkillResponse> addMySkill(
            @PathVariable Integer skillId,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(skillService.addSkillToUser(userId, userType, skillId));
    }

    /** DELETE /api/skills/my/{skillId} — remove a skill from the current user's profile */
    @DeleteMapping("/my/{skillId}")
    public ResponseEntity<Void> removeMySkill(
            @PathVariable Integer skillId,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        skillService.removeSkillFromUser(userId, userType, skillId);
        return ResponseEntity.noContent().build();
    }
}
