package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.time.OffsetDateTime;
import java.util.UUID;
import com.skillbridge.model.Report;

/**
 * Report response for admin reports page.
 * GET /api/admin/reports and GET /api/admin/reports/user/{type}/{id}
 */

@Data @Builder
public class ReportResponse {
    private UUID id;
    private UUID reporterId;
    private String reporterType;
    private String reporterName;           // fetched: firstName + lastName or businessName
    private UUID reportedUserId;
    private String reportedUserType;
    private String reportedUserName;       // fetched
    private String reason;
    private String description;
    private OffsetDateTime createdAt;
    private Long reportCount;              // populated in getMostReportedUsers aggregation

    public static ReportResponse fromEntity(Report entity, String reporterName, String reportedUserName) {
        return ReportResponse.builder()
            .id(entity.getId())
            .reporterId(entity.getReporterId())
            .reporterType(entity.getReporterType().name())
            .reporterName(reporterName)
            .reportedUserId(entity.getReportedUserId())
            .reportedUserType(entity.getReportedUserType().name())
            .reportedUserName(reportedUserName)
            .reason(entity.getReason().name())
            .description(entity.getDescription())
            .createdAt(entity.getCreatedAt())
            .build();
    }
}
