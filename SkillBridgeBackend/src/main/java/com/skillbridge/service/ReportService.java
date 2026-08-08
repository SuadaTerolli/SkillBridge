package com.skillbridge.service;

import com.skillbridge.dto.request.SubmitReportRequest;
import com.skillbridge.dto.response.ReportResponse;

import java.util.List;
import java.util.UUID;

/**
 * Service for user reports.
 *
 * submitReport(SubmitReportRequest request, UUID reporterId, String reporterType):
 *   - Cannot report yourself → 400
 *   - Create Report entity, save
 *   - Send 'new_report' notification to all admins with 'manage_reports' permission
 *   - Return ReportResponse
 *
 * getMostReportedUsers(UUID adminId):
 *   - requirePermission(adminId, 'manage_reports')
 *   - Call ReportRepository.findMostReportedUsers()
 *   - For each result, fetch the user's name from the correct table
 *   - Return list of ReportResponse with reportCount
 *
 * getReportsForUser(UUID adminId, UUID reportedUserId, String reportedUserType):
 *   - requirePermission(adminId, 'manage_reports')
 *   - Return all individual reports against this user
 *
 * dismissAllReports(UUID adminId, UUID reportedUserId, String reportedUserType):
 *   - requirePermission(adminId, 'manage_reports')
 *   - Delete all reports for this user
 */

public interface ReportService {
    ReportResponse submitReport(SubmitReportRequest request, UUID reporterId, String reporterType);
    List<ReportResponse> getMostReportedUsers(UUID adminId);
    List<ReportResponse> getReportsForUser(UUID adminId, UUID reportedUserId, String reportedUserType);
    void dismissAllReports(UUID adminId, UUID reportedUserId, String reportedUserType);
}
