package com.skillbridge.controller;

import com.skillbridge.component.UserTypeResolver;
import com.skillbridge.dto.request.CreateOtherUserRequest;
import com.skillbridge.dto.request.UpdateOtherUserRequest;
import com.skillbridge.dto.request.UpdateProfileVisibilityRequest;
import com.skillbridge.dto.response.OtherUserPublicResponse;
import com.skillbridge.dto.response.OtherUserResponse;
import com.skillbridge.dto.response.SkillResponse;
import com.skillbridge.service.OtherUserService;
import com.skillbridge.service.SkillService;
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
 *   POST   /api/other-users              → createOtherUser (201)
 *   GET    /api/other-users/me           → getMyProfile (200)
 *   PUT    /api/other-users/me           → updateMyProfile (200)
 *   GET    /api/other-users/{id}/public  → getPublicProfile (200, visibility checked)
 *   DELETE /api/other-users/me           → deleteAccount (204)
 *   GET    /api/other-users/me/skills    → getMySkills (200)
 *   POST   /api/other-users/me/skills    → addSkill (201)
 *   DELETE /api/other-users/me/skills/{skillId} → removeSkill (204)
 */

/**
 * REST controller for other_user profile and skill endpoints.
 * Mirrors StudentController exactly — same pattern, different service and userType = "other_user".
 *
 * Extract to a shared @Component UserTypeResolver to avoid duplication.
 */

@RestController
@RequestMapping("/api/other-users")
@RequiredArgsConstructor
public class OtherUserController {

    private final OtherUserService otherUserService;
    private final SkillService skillService;
    private final UserTypeResolver userTypeResolver;

    @PostMapping
    public ResponseEntity<OtherUserResponse> createOtherUser(
            @Valid @RequestBody CreateOtherUserRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(otherUserService.createOtherUser(request, userId));
    }

    @GetMapping("/me")
    public ResponseEntity<OtherUserResponse> getMyProfile(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(otherUserService.getMyProfile(userId));
    }

    @PutMapping("/me")
    public ResponseEntity<OtherUserResponse> updateMyProfile(
            @Valid @RequestBody UpdateOtherUserRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(otherUserService.updateMyProfile(userId, request));
    }

    @GetMapping("/{id}/public")
    public ResponseEntity<OtherUserPublicResponse> getPublicProfile(
            @PathVariable UUID id,
            Authentication authentication) {
        // See StudentController.getPublicProfile — anonymous principal is a
        // String, not a UUID. Pattern-match before casting.
        UUID requesterId = (authentication != null
                            && authentication.getPrincipal() instanceof UUID u)
            ? u : null;
        String requesterType = userTypeResolver.resolveUserType(requesterId);
        return ResponseEntity.ok(otherUserService.getPublicProfile(id, requesterId, requesterType));
    }

    /**
     * GET /api/other-users/public?search=name
     * Public listing for guest / cross-role search. Excludes users who hid
     * their profile from the requester's role (or from guests when there is
     * no authentication).
     */
    @GetMapping("/public")
    public ResponseEntity<List<OtherUserPublicResponse>> listPublic(
            @RequestParam(required = false) String search,
            Authentication authentication) {
        UUID requesterId = (authentication != null
                            && authentication.getPrincipal() instanceof UUID u)
            ? u : null;
        String requesterType = userTypeResolver.resolveUserType(requesterId);
        return ResponseEntity.ok(otherUserService.listPublic(search, requesterId, requesterType));
    }

    @PutMapping("/me/visibility")
    public ResponseEntity<Void> updateProfileVisibility(
            @RequestBody UpdateProfileVisibilityRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        otherUserService.updateProfileVisibility(userId, request);
        return ResponseEntity.noContent().build();
    }

    /**
     * GET /api/other-users/me/visibility
     * Read the current other-user's privacy settings so the edit-profile page
     * can pre-fill the toggles. Defaults to false (nothing hidden).
     */
    @GetMapping("/me/visibility")
    public ResponseEntity<java.util.Map<String, Boolean>> getProfileVisibility(
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(otherUserService.getProfileVisibility(userId));
    }

    @DeleteMapping("/me")
    public ResponseEntity<Void> deleteAccount(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        otherUserService.deleteAccount(userId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me/skills")
    public ResponseEntity<List<SkillResponse>> getMySkills(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(skillService.getUserSkills(userId, "other_user"));
    }

    @PostMapping("/me/skills")
    public ResponseEntity<SkillResponse> addSkill(
            @RequestBody Map<String, Integer> body,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(skillService.addSkillToUser(userId, "other_user", body.get("skillId")));
    }

    @DeleteMapping("/me/skills/{skillId}")
    public ResponseEntity<Void> removeSkill(
            @PathVariable Integer skillId,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        skillService.removeSkillFromUser(userId, "other_user", skillId);
        return ResponseEntity.noContent().build();
    }
}
