package com.skillbridge.service.impl;

import org.springframework.stereotype.Service;
import lombok.RequiredArgsConstructor;
import com.skillbridge.service.ReportService;
import com.skillbridge.service.NotificationService;
import com.skillbridge.repository.ReportRepository;
import com.skillbridge.repository.AdminRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.dto.request.SubmitReportRequest;
import com.skillbridge.dto.response.ReportResponse;
import com.skillbridge.model.Admin;
import com.skillbridge.model.AdminPermission;
import com.skillbridge.model.Report;
import com.skillbridge.model.ReportReason;
import com.skillbridge.model.UserType;
import com.skillbridge.exception.BadRequestException;
import com.skillbridge.exception.ForbiddenException;

import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ReportServiceImpl implements ReportService {

    private final ReportRepository reportRepository;
    private final AdminRepository adminRepository;
    private final NotificationService notificationService;
    private final StudentRepository studentRepository;
    private final OtherUserRepository otherUserRepository;
    private final BusinessRepository businessRepository;

    private String resolveDisplayName(UUID userId, UserType userType) {
        return switch (userType) {
            case STUDENT -> studentRepository.findById(userId)
                .map(s -> s.getFirstName() + " " + s.getLastName()).orElse(null);
            case OTHER_USER -> otherUserRepository.findById(userId)
                .map(u -> u.getFirstName() + " " + u.getLastName()).orElse(null);
            case BUSINESS -> businessRepository.findById(userId)
                .map(b -> b.getBusinessName()).orElse(null);
            default -> null;
        };
    }

    private void verifyAdminExists(UUID adminId) {
        adminRepository.findById(adminId)
            .orElseThrow(() -> new ForbiddenException("Admin not found"));
    }

    private void verifyAdminPermission(UUID adminId, AdminPermission permission) {
        Admin admin = adminRepository.findById(adminId)
            .orElseThrow(() -> new ForbiddenException("Admin not found"));
        if (!Boolean.TRUE.equals(admin.getIsActive())) {
            throw new ForbiddenException("Admin account is inactive");
        }
        if (!admin.getPermissions().contains(permission)) {
            throw new ForbiddenException("You do not have permission: " + permission.name());
        }
    }

    @Override
    public ReportResponse submitReport(SubmitReportRequest request, UUID reporterId, String reporterType) {
        if (reporterId.equals(request.getReportedUserId())) {
            throw new BadRequestException("You cannot report yourself");
        }

        UserType reportedType = UserType.valueOf(request.getReportedUserType().toUpperCase());
        boolean exists = switch (reportedType) {
            case STUDENT -> studentRepository.existsById(request.getReportedUserId());
            case OTHER_USER -> otherUserRepository.existsById(request.getReportedUserId());
            case BUSINESS -> businessRepository.existsById(request.getReportedUserId());
            default -> false;
        };
        if (!exists) {
            throw new BadRequestException("Reported user does not exist");
        }

        UserType reporterUserType = UserType.valueOf(reporterType.toUpperCase());
        Report report = Report.builder()
            .reporterId(reporterId)
            .reporterType(reporterUserType)
            .reportedUserId(request.getReportedUserId())
            .reportedUserType(reportedType)
            .reason(ReportReason.valueOf(request.getReason().toUpperCase()))
            .description(request.getDescription())
            .build();
        report = reportRepository.save(report);

        notificationService.sendToAllAdminsWithPermission(
            "MANAGE_REPORTS", "new_report",
            "New report submitted", "A user has been reported");

        String reporterName = resolveDisplayName(reporterId, reporterUserType);
        String reportedName = resolveDisplayName(request.getReportedUserId(), reportedType);
        return ReportResponse.fromEntity(report, reporterName, reportedName);
    }

    @Override
    public List<ReportResponse> getMostReportedUsers(UUID adminId) {
        verifyAdminExists(adminId);
        return reportRepository.findMostReportedUsers().stream()
            .map(row -> {
                UUID reportedUserId = (UUID) row[0];
                UserType reportedUserType = (UserType) row[1];
                Long count = ((Number) row[2]).longValue();
                String reportedName = resolveDisplayName(reportedUserId, reportedUserType);
                return ReportResponse.builder()
                    .reportedUserId(reportedUserId)
                    .reportedUserType(reportedUserType.name())
                    .reportedUserName(reportedName)
                    .reportCount(count)
                    .build();
            })
            .collect(Collectors.toList());
    }

    @Override
    public List<ReportResponse> getReportsForUser(UUID adminId, UUID reportedUserId, String reportedUserType) {
        verifyAdminExists(adminId);
        // reportedUserType is @Enumerated(STRING) UserType — Hibernate 6 won't
        // coerce a String to the enum here. Same fix pattern as every other
        // enum-vs-String JPQL repo in this codebase.
        UserType targetType;
        try {
            targetType = UserType.valueOf(reportedUserType.toUpperCase());
        } catch (IllegalArgumentException e) {
            return java.util.Collections.emptyList();
        }
        return reportRepository.findAllByReportedUserIdAndReportedUserType(
                reportedUserId, targetType)
            .stream()
            .map(r -> {
                String reporterName = resolveDisplayName(r.getReporterId(), r.getReporterType());
                String reportedName = resolveDisplayName(r.getReportedUserId(), r.getReportedUserType());
                return ReportResponse.fromEntity(r, reporterName, reportedName);
            })
            .collect(Collectors.toList());
    }

    @Override
    @org.springframework.transaction.annotation.Transactional
    public void dismissAllReports(UUID adminId, UUID reportedUserId, String reportedUserType) {
        verifyAdminPermission(adminId, AdminPermission.MANAGE_REPORTS);
        UserType targetType;
        try {
            targetType = UserType.valueOf(reportedUserType.toUpperCase());
        } catch (IllegalArgumentException e) {
            return;
        }
        reportRepository.deleteAllByReportedUserIdAndReportedUserType(
            reportedUserId, targetType);
    }
}
