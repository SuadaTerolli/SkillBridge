package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.math.BigDecimal;
import java.util.List;

/**
 * Admin statistics response for GET /api/admin/statistics.
 * Requires 'view_statistics' permission.
 *
 * MonthlyStats inner class holds per-month user growth data for line charts.
 * RevenueStats holds revenue breakdown for bar/donut charts.
 */

@Data @Builder
public class StatisticsResponse {

    private Long totalStudents;
    private Long totalOtherUsers;
    private Long totalBusinesses;
    private Long pendingApprovals;       // students with approvalStatus = 'pending'
    private Long activeJobs;             // jobs with status = 'open'
    private Long completedJobs;

    private BigDecimal totalRevenue;     // sum of all completed payments
    /**
     * Revenue collected during the current calendar month (year + month
     * match `now`). Same status filter as totalRevenue — counted from any
     * payment row that's not refunded/failed. Frontend admin dashboard
     * shows this as the "Revenue this month" tile.
     */
    private BigDecimal revenueThisMonth;
    private Long monthlySubscriptions;  // count of active monthly plans
    private Long annualSubscriptions;   // count of active annual plans

    /** User growth per month for last 12 months. */
    private List<MonthlyStats> userGrowth;

    /** Revenue per month for last 12 months. */
    private List<MonthlyRevenue> revenueHistory;

    @Data @Builder
    public static class MonthlyStats {
        private String month;           // e.g. "2026-01"
        private Long students;
        private Long otherUsers;
        private Long businesses;
    }

    @Data @Builder
    public static class MonthlyRevenue {
        private String month;
        private BigDecimal totalAmount;
    }
}
