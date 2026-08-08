package com.skillbridge.service;

import com.skillbridge.dto.request.ApproveStudentRequest;
import com.skillbridge.dto.request.CreateStudentRequest;
import com.skillbridge.dto.request.RenewAcademicRequest;
import com.skillbridge.dto.request.UpdateStudentRequest;
import com.skillbridge.dto.request.UpgradeToPaidRequest;
import com.skillbridge.dto.response.StudentPublicResponse;
import com.skillbridge.dto.response.StudentResponse;
import com.skillbridge.dto.request.UpdateProfileVisibilityRequest;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Service for all student-related business logic.
 *
 * createStudent(CreateStudentRequest request, UUID userId):
 *   - Check no student already exists with this userId → 409 if exists
 *   - Map request to Student entity, set id = userId, approvalStatus = 'pending'
 *   - Save to DB
 *   - Send 'new_student_signup' notification to all admins with 'approve_students' permission
 *   - Return StudentResponse
 *
 * getMyProfile(UUID userId):
 *   - Find student by id → 404 if not found
 *   - Fetch average stars from ReviewRepository.findAverageStarsByRevieweeIdAndRevieweeType()
 *   - Return StudentResponse with averageStars and reviewCount
 *
 * updateMyProfile(UUID userId, UpdateStudentRequest request):
 *   - Find student → 404 if not found
 *   - Update only non-null fields from request (patch-style update)
 *   - Save and return StudentResponse
 *
 * getPublicProfile(UUID profileId, UUID requesterId, String requesterType):
 *   - Find student → 404 if not found
 *   - Check ProfileVisibility settings:
 *       * If requesterType = 'business' → always return profile
 *       * If requesterType = null (guest) and hiddenFromGuests = true → throw 403
 *       * If requesterType = 'student' and hiddenFromStudents = true → throw 403
 *       * If requesterType = 'other_user' and hiddenFromOtherUsers = true → throw 403
 *   - Fetch skills, reviews, averageStars
 *   - Return StudentPublicResponse
 *
 * deleteAccount(UUID userId):
 *   - Find student → 404 if not found
 *   - Delete from students table
 *   - Call SupabaseAdminService.deleteAuthUser(userId) to delete from auth.users
 *
 * listAll(String approvalStatus, String city):
 *   - Used by admin user list page
 *   - Filter by approvalStatus if provided
 *   - Filter by city if provided
 *   - Return List<StudentResponse>
 *
 * approveStudent(UUID studentId, UUID adminId, ApproveStudentRequest request):
 *   - Requires 'approve_students' permission (checked in AdminService or here)
 *   - Find student → 404
 *   - Set approvalStatus = 'approved', approvedBy = adminId, approvedAt = now, accountExpiresAt
 *   - Save
 *   - Send 'account_approved' notification to student
 *   - Return StudentResponse
 *
 * rejectStudent(UUID studentId, UUID adminId, String rejectionReason):
 *   - Requires 'reject_students' permission
 *   - Set approvalStatus = 'rejected', rejectionReason, approvedBy = adminId, approvedAt = now
 *   - Send 'account_rejected' notification to student
 *   - Delete student record (admin chose to reject fully)
 *   - Call SupabaseAdminService.deleteAuthUser(studentId)
 */

public interface StudentService {
    StudentResponse createStudent(CreateStudentRequest request, UUID userId);
    StudentResponse getMyProfile(UUID userId);
    StudentResponse updateMyProfile(UUID userId, UpdateStudentRequest request);
    StudentPublicResponse getPublicProfile(UUID profileId, UUID requesterId, String requesterType);
    void deleteAccount(UUID userId);
    List<StudentResponse> listAll(String approvalStatus, String city);
    StudentResponse approveStudent(UUID studentId, UUID adminId, ApproveStudentRequest request);
    void rejectStudent(UUID studentId, UUID adminId, String rejectionReason);
    void updateProfileVisibility(UUID userId, UpdateProfileVisibilityRequest request);
    /** Read current student's privacy flags. Defaults missing rows to all-false. */
    Map<String, Boolean> getProfileVisibility(UUID userId);
    /**
     * Public listing of students for guest or cross-role search. Filters out
     * students whose ProfileVisibility hides them from {@code requesterType}.
     */
    List<StudentPublicResponse> listPublic(String search, UUID requesterId, String requesterType);
    StudentResponse renewAcademicStatus(UUID userId, RenewAcademicRequest request);
    Map<String, String> upgradeToPaid(UUID userId, UpgradeToPaidRequest request);

    // ── pay-first flow ───────────────────────────────────────────────────────

    /** Returns lightweight info on every confirmed-but-not-yet-approved student signup. */
    List<Map<String, Object>> listPendingStudents(UUID adminId);

    /**
     * Materialise a pending student signup into a real auth.users + students
     * row, delete the pending row, and email the student.
     */
    Map<String, Object> approvePendingStudent(UUID pendingSignupId, UUID adminId,
                                              ApproveStudentRequest request);

    /** Email + delete the pending row without ever creating an auth user. */
    void rejectPendingStudent(UUID pendingSignupId, UUID adminId, String reason);
}
