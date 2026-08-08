package com.skillbridge.controller;

import com.skillbridge.dto.request.*;
import com.skillbridge.dto.response.*;
import com.skillbridge.service.*;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * REST controller for all admin panel operations.
 * @RequestMapping("/api/admin")
 *
 * ALL endpoints here require a valid JWT AND the admin must exist in the admins table.
 * Permission checks are done inside each service method via AdminService.requirePermission().
 *
 * ── USER MANAGEMENT (requires 'manage_users' equivalent permissions) ──────────
 *
 *   GET /api/admin/users
 *     → list all users across types
 *     Query params: type (student/other_user/business/all), pendingOnly (boolean)
 *     Returns: list of user responses (type-specific)
 *
 *   GET /api/admin/students/{id}          → full student detail
 *   GET /api/admin/other-users/{id}       → full other_user detail
 *   GET /api/admin/businesses/{id}        → full business detail
 *
 *   PUT  /api/admin/students/{id}/approve  → approveStudent (requires 'approve_students')
 *   POST /api/admin/students/{id}/reject   → rejectStudent  (requires 'reject_students')
 *
 *   DELETE /api/admin/users/{type}/{id}   → deleteAccount (requires 'delete_accounts')
 *                                           type = 'student', 'other_user', 'business'
 *
 * ── SKILLS (requires 'manage_skills') ────────────────────────────────────────
 *
 *   GET    /api/admin/skills/pending       → listPendingSkills
 *   PUT    /api/admin/skills/{id}/approve  → approveSkill
 *   PUT    /api/admin/skills/{id}/reject   → rejectSkill
 *   DELETE /api/admin/skills/{id}          → deleteApprovedSkill
 *
 * ── REPORTS (requires 'manage_reports') ──────────────────────────────────────
 *
 *   GET    /api/admin/reports                          → getMostReportedUsers
 *   GET    /api/admin/reports/user/{type}/{id}         → getReportsForUser
 *   DELETE /api/admin/reports/user/{type}/{id}/dismiss → dismissAllReports
 *
 * ── STATISTICS (requires 'view_statistics') ──────────────────────────────────
 *
 *   GET /api/admin/statistics → getStatistics
 *
 * ── ADMIN MANAGEMENT (requires 'manage_admin_permissions') ───────────────────
 *
 *   GET    /api/admin/admins              → listAllAdmins
 *   GET    /api/admin/admins/{id}         → getAdminDetail
 *   POST   /api/admin/admins              → addAdmin (requires 'add_admins')
 *   PUT    /api/admin/admins/{id}/permissions → updatePermissions
 *   DELETE /api/admin/admins/{id}         → removeAdmin (requires 'remove_admins')
 *
 * ── PDF EXPORT ────────────────────────────────────────────────────────────────
 *
 *   GET /api/users/{type}/{id}/history/pdf → generatePdf
 *     Returns byte[] with Content-Type: application/pdf
 *     Content-Disposition: attachment; filename="history.pdf"
 *
 * Extract adminId (UUID) from authentication.getPrincipal() for every method.
 * Inject: AdminService, StudentService, OtherUserService, BusinessService,
 *         SkillService, ReportService, PdfExportService.
 */

@RestController
@RequestMapping("/api/admin")
@RequiredArgsConstructor
public class AdminController {

    private final AdminService adminService;
    private final StudentService studentService;
    private final OtherUserService otherUserService;
    private final BusinessService businessService;
    private final SkillService skillService;
    private final ReportService reportService;
    private final PdfExportService pdfExportService;

    // ── USER MANAGEMENT ──

    @GetMapping("/users")
    public ResponseEntity<List<?>> listAllUsers(
            @RequestParam(defaultValue = "all") String type,
            @RequestParam(defaultValue = "false") boolean pendingOnly,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        if ("student".equals(type)) {
            List<StudentResponse> students = studentService.listAll(pendingOnly ? "PENDING" : null, null);
            return ResponseEntity.ok(students);
        } else if ("other_user".equals(type)) {
            List<OtherUserResponse> otherUsers = otherUserService.listAll(null);
            return ResponseEntity.ok(otherUsers);
        } else if ("business".equals(type)) {
            List<BusinessResponse> businesses = businessService.listAll();
            return ResponseEntity.ok(businesses);
        } else {
            // all - combine lists
            List<StudentResponse> students = studentService.listAll(pendingOnly ? "PENDING" : null, null);
            List<OtherUserResponse> otherUsers = otherUserService.listAll(null);
            List<BusinessResponse> businesses = businessService.listAll();
            List<Object> all = new java.util.ArrayList<>();
            all.addAll(students);
            all.addAll(otherUsers);
            all.addAll(businesses);
            return ResponseEntity.ok(all);
        }
    }

    @GetMapping("/students/{id}")
    public ResponseEntity<StudentResponse> getStudentDetail(@PathVariable UUID id, Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(studentService.getMyProfile(id)); // admin can see full profile
    }

    @GetMapping("/other-users/{id}")
    public ResponseEntity<OtherUserResponse> getOtherUserDetail(@PathVariable UUID id, Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(otherUserService.getMyProfile(id));
    }

    @GetMapping("/businesses/{id}")
    public ResponseEntity<BusinessResponse> getBusinessDetail(@PathVariable UUID id, Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(businessService.getMyProfile(id));
    }

    @PutMapping("/students/{id}/approve")
    public ResponseEntity<StudentResponse> approveStudent(
            @PathVariable UUID id,
            @Valid @RequestBody ApproveStudentRequest request,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(studentService.approveStudent(id, adminId, request));
    }

    @PostMapping("/students/{id}/reject")
    public ResponseEntity<Void> rejectStudent(
            @PathVariable UUID id,
            @RequestBody(required = false) java.util.Map<String, String> body,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        // Treat a missing body as "no reason given" rather than NPE-ing on .get().
        String reason = (body == null) ? null : body.get("reason");
        studentService.rejectStudent(id, adminId, reason);
        return ResponseEntity.noContent().build();
    }

    /**
     * List pending student signups (rows in pending_signups for STUDENT users
     * who confirmed their email and are now waiting for an admin to approve).
     *
     * GET /api/admin/pending-students
     */
    @GetMapping("/pending-students")
    public ResponseEntity<java.util.List<java.util.Map<String, Object>>> listPendingStudents(
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(studentService.listPendingStudents(adminId));
    }

    /**
     * Approve a pending student signup. Creates the Supabase auth.users entry
     * with the password the student picked, creates the matching students row,
     * deletes the pending_signups row, and emails the student.
     *
     * POST /api/admin/pending-students/{pendingSignupId}/approve
     */
    @PostMapping("/pending-students/{pendingSignupId}/approve")
    public ResponseEntity<java.util.Map<String, Object>> approvePendingStudent(
            @PathVariable UUID pendingSignupId,
            @RequestBody(required = false) ApproveStudentRequest request,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(studentService.approvePendingStudent(pendingSignupId, adminId, request));
    }

    /**
     * Reject a pending student signup — emails the student and deletes the
     * pending_signups row.
     */
    @PostMapping("/pending-students/{pendingSignupId}/reject")
    public ResponseEntity<Void> rejectPendingStudent(
            @PathVariable UUID pendingSignupId,
            @RequestBody(required = false) java.util.Map<String, String> body,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        studentService.rejectPendingStudent(pendingSignupId, adminId,
            body == null ? null : body.get("reason"));
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/users/{type}/{id}")
    public ResponseEntity<Void> deleteUser(
            @PathVariable String type,
            @PathVariable UUID id,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        if ("student".equals(type)) {
            studentService.deleteAccount(id);
        } else if ("other_user".equals(type)) {
            otherUserService.deleteAccount(id);
        } else if ("business".equals(type)) {
            businessService.deleteAccount(id);
        }
        return ResponseEntity.noContent().build();
    }

    // ── SKILLS ──

    @GetMapping("/skills/pending")
    public ResponseEntity<List<PendingSkillResponse>> listPendingSkills(Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(skillService.listPendingSkills(adminId));
    }

    @PutMapping("/skills/{id}/approve")
    public ResponseEntity<Void> approveSkill(@PathVariable Integer id, Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        skillService.approveSkill(adminId, id);
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/skills/{id}/reject")
    public ResponseEntity<Void> rejectSkill(@PathVariable Integer id, Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        skillService.rejectSkill(adminId, id);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/skills/{id}")
    public ResponseEntity<Void> deleteApprovedSkill(@PathVariable Integer id, Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        skillService.deleteApprovedSkill(adminId, id);
        return ResponseEntity.noContent().build();
    }

    // ── REPORTS ──

    @GetMapping("/reports")
    public ResponseEntity<List<ReportResponse>> getMostReportedUsers(Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(reportService.getMostReportedUsers(adminId));
    }

    @GetMapping("/reports/user/{type}/{id}")
    public ResponseEntity<List<ReportResponse>> getReportsForUser(
            @PathVariable String type,
            @PathVariable UUID id,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(reportService.getReportsForUser(adminId, id, type));
    }

    @DeleteMapping("/reports/user/{type}/{id}/dismiss")
    public ResponseEntity<Void> dismissAllReports(
            @PathVariable String type,
            @PathVariable UUID id,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        reportService.dismissAllReports(adminId, id, type);
        return ResponseEntity.noContent().build();
    }

    // ── STATISTICS ──

    @GetMapping("/statistics")
    public ResponseEntity<StatisticsResponse> getStatistics(Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(adminService.getStatistics(adminId));
    }

    // ── ADMIN MANAGEMENT ──

    /**
     * GET /api/admin/admins/me — the currently authenticated admin's record,
     * including their permissions[]. The frontend admin layout calls this on
     * mount so it can hide/disable UI for permissions the admin doesn't have
     * and show NoAccessPage on routes they're not allowed to use.
     *
     * No requirePermission gate — every authenticated admin can read their
     * own permission set.
     */
    @GetMapping("/admins/me")
    public ResponseEntity<AdminResponse> getMe(Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(adminService.getMe(adminId));
    }

    /**
     * PUT /api/admin/admins/me — update the calling admin's OWN profile
     * (email, name, phone, avatar). Permissions are not editable here; an
     * admin cannot change their own permissions.
     */
    @PutMapping("/admins/me")
    public ResponseEntity<AdminResponse> updateMyProfile(
            @Valid @RequestBody com.skillbridge.dto.request.UpdateMyAdminProfileRequest request,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(adminService.updateMyProfile(adminId, request));
    }

    @GetMapping("/admins")
    public ResponseEntity<List<AdminResponse>> listAllAdmins(Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(adminService.listAllAdmins(adminId));
    }

    @GetMapping("/admins/{id}")
    public ResponseEntity<AdminResponse> getAdminDetail(@PathVariable UUID id, Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(adminService.getAdminDetail(adminId, id));
    }

    @PostMapping("/admins")
    public ResponseEntity<AdminResponse> addAdmin(
            @Valid @RequestBody AddAdminRequest request,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.status(org.springframework.http.HttpStatus.CREATED)
                .body(adminService.addAdmin(adminId, request));
    }

    @PutMapping("/admins/{id}/permissions")
    public ResponseEntity<AdminResponse> updatePermissions(
            @PathVariable UUID id,
            @Valid @RequestBody UpdatePermissionsRequest request,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(adminService.updatePermissions(adminId, id, request));
    }

    @DeleteMapping("/admins/{id}")
    public ResponseEntity<Void> removeAdmin(@PathVariable UUID id, Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        adminService.removeAdmin(adminId, id);
        return ResponseEntity.noContent().build();
    }

    // ── PDF EXPORT ──

    @GetMapping("/users/{type}/{id}/history/pdf")
    public ResponseEntity<byte[]> generatePdf(
            @PathVariable String type,
            @PathVariable UUID id,
            Authentication authentication) {
        UUID adminId = (UUID) authentication.getPrincipal();
        byte[] pdf = pdfExportService.generateJobHistoryPdf(id, type);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_PDF_VALUE)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"history.pdf\"")
                .body(pdf);
    }
}
