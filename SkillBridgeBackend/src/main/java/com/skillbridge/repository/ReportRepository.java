package com.skillbridge.repository;

import com.skillbridge.model.Report;
import com.skillbridge.model.UserType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface ReportRepository extends JpaRepository<Report, UUID> {

    /**
     * Return all reports filed against a specific user.
     *
     * IMPORTANT: `reportedUserType` is @Enumerated(STRING) UserType. Hibernate 6
     * refuses to coerce a String parameter into the enum field and throws
     *   InvalidDataAccessApiUsageException: Argument [STUDENT] of type
     *   [java.lang.String] did not match parameter type
     *   [com.skillbridge.model.UserType]
     * — same root cause as every other JPQL repo fix in this codebase. Pass
     * the actual UserType enum, NOT a String.
     */
    List<Report> findAllByReportedUserIdAndReportedUserType(UUID userId, UserType userType);

    /** Return reported users ranked by the number of reports they have received. */
    @Query("SELECT r.reportedUserId, r.reportedUserType, COUNT(r) as reportCount " +
           "FROM Report r GROUP BY r.reportedUserId, r.reportedUserType " +
           "ORDER BY reportCount DESC")
    List<Object[]> findMostReportedUsers();

    /** Delete all reports for a specific reported user. Same enum rule as above. */
    void deleteAllByReportedUserIdAndReportedUserType(UUID userId, UserType userType);
}
