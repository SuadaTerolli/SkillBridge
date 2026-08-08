package com.skillbridge.controller;

import com.skillbridge.service.ReportService;
import com.skillbridge.component.UserTypeResolver;
import com.skillbridge.dto.request.SubmitReportRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

/**
 * REST controller for reports.
 *
 * USER ENDPOINT:
 *   POST /api/reports              → submitReport (201) [any authenticated user]
 *
 * ADMIN ENDPOINTS (require 'manage_reports' permission):
 *   GET    /api/admin/reports                              → getMostReportedUsers
 *   GET    /api/admin/reports/user/{type}/{id}             → getReportsForUser
 *   DELETE /api/admin/reports/user/{type}/{id}/dismiss     → dismissAllReports (204)
 *
 * Note: Admin endpoints could be in AdminController instead.
 * Decide with Copilot which approach to use — one controller is cleaner for admin operations.
 *
 * Admin endpoints can be here or moved to AdminController.
 */

@RestController
@RequiredArgsConstructor
public class ReportController {
    private final ReportService reportService;
    private final UserTypeResolver userTypeResolver;

    @PostMapping("/api/reports")
    public ResponseEntity<Void> submitReport(
            @Valid @RequestBody SubmitReportRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        reportService.submitReport(request, userId, userType);
        return ResponseEntity.status(HttpStatus.CREATED).build();
    }
}
