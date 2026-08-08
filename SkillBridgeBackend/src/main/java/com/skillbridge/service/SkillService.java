package com.skillbridge.service;

import com.skillbridge.dto.request.SubmitSkillRequest;
import com.skillbridge.dto.response.PendingSkillResponse;
import com.skillbridge.dto.response.SkillResponse;

import java.util.List;
import java.util.UUID;

/**
 * Service for skill management (master list + user submissions + admin approval).
 *
 * getAllSkills(String search):
 *   - If search is null/blank: return all skills ordered by name
 *   - If search provided: case-insensitive LIKE search on name
 *   - Return List<SkillResponse>
 *
 * submitSkillForApproval(SubmitSkillRequest request, UUID submitterId, String submitterType):
 *   - Validate name: min 2 chars, only letters/numbers/spaces/hyphens
 *     → throw BadRequestException if invalid
 *   - Normalize: trim + lowercase
 *   - Check if name already in skills table (case-insensitive) → 409 ConflictException
 *   - Check if already in pending_skills with status='pending' → 409 ConflictException
 *   - Create PendingSkill and save
 *   - Send 'new_skill_submission' notification to all admins with 'manage_skills' permission
 *   - Return PendingSkillResponse
 *
 * addSkillToUser(UUID userId, String userType, Integer skillId):
 *   - Find skill → 404 if not found
 *   - Check user doesn't already have this skill → 409 if exists
 *   - Create UserSkill with composite key (userId, userType, skillId)
 *   - Save and return SkillResponse
 *
 * removeSkillFromUser(UUID userId, String userType, Integer skillId):
 *   - Delete from user_skills where (userId, userType, skillId)
 *   - 404 if not found
 *
 * getUserSkills(UUID userId, String userType):
 *   - Return List<SkillResponse> for this user
 *
 * --- ADMIN METHODS (all require 'manage_skills' permission via AdminService.requirePermission) ---
 *
 * listPendingSkills(UUID adminId):
 *   - Return List<PendingSkillResponse> where status = 'pending'
 *
 * approveSkill(UUID adminId, Integer pendingSkillId):
 *   - Fetch pending skill → 404
 *   - Check not already approved → 409
 *   - Check not already in skills table → insert if not exists, else just approve
 *   - Set status = 'approved', reviewedBy = adminId, reviewedAt = now
 *   - INSERT into skills table with the approved name
 *   - Save PendingSkill status update
 *
 * rejectSkill(UUID adminId, Integer pendingSkillId):
 *   - Set status = 'rejected', reviewedBy = adminId, reviewedAt = now
 *   - Save
 *
 * deleteApprovedSkill(UUID adminId, Integer skillId):
 *   - Requires 'manage_skills' permission
 *   - Delete skill from skills table
 *   - Cascade deletes user_skills and job_skills via DB ON DELETE CASCADE
 */

public interface SkillService {
    List<SkillResponse> getAllSkills(String search);
    PendingSkillResponse submitSkillForApproval(SubmitSkillRequest request, UUID submitterId, String submitterType);
    SkillResponse addSkillToUser(UUID userId, String userType, Integer skillId);
    void removeSkillFromUser(UUID userId, String userType, Integer skillId);
    List<SkillResponse> getUserSkills(UUID userId, String userType);
    /**
     * Return all PENDING submissions a given user is still waiting on.
     * Drives the "Pending approval" chips on the student / other_user /
     * business edit screens — without this they show empty after a
     * page refresh because the local React state is lost.
     */
    List<PendingSkillResponse> getMyPendingSkills(UUID userId);
    List<PendingSkillResponse> listPendingSkills(UUID adminId);
    void approveSkill(UUID adminId, Integer pendingSkillId);
    void rejectSkill(UUID adminId, Integer pendingSkillId);
    void deleteApprovedSkill(UUID adminId, Integer skillId);
}
