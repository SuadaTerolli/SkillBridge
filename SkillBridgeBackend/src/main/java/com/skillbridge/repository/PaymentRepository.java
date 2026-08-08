package com.skillbridge.repository;

import com.skillbridge.model.Payment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface PaymentRepository extends JpaRepository<Payment, UUID> {

    /** Return payment history for a user. */
    List<Payment> findAllByUserId(UUID userId);

    /** Return all payments filtered by status. */
    List<Payment> findAllByStatus(String status);

    /**
     * Monthly revenue totals.
     *
     * Sums payments where status is 'completed' OR 'pending'. This is the
     * production-correct filter:
     *   • 'completed' rows are real money received,
     *   • 'pending' rows catch sandbox PayPal payments whose callback
     *     hasn't landed yet (their paid_at stays NULL),
     *   • 'failed' and 'refunded' rows are excluded so revenue isn't
     *     inflated.
     *
     * Date bucketing falls back to created_at when paid_at is null so
     * pending rows still show in the month they were initiated.
     */
    @Query(value = "SELECT EXTRACT(YEAR FROM COALESCE(paid_at, created_at)) AS year, " +
            "EXTRACT(MONTH FROM COALESCE(paid_at, created_at)) AS month, " +
            "SUM(amount) AS total " +
            "FROM payments " +
            // The status column is @Enumerated(STRING) so Hibernate stores
            // the enum name uppercase — 'COMPLETED', 'PENDING'. The previous
            // lowercase filter ('completed','pending') matched nothing and
            // the dashboard reported €0. LOWER() makes this resilient to
            // either case if someone ever changes the storage style.
            "WHERE LOWER(status) IN ('completed', 'pending') " +
            "GROUP BY EXTRACT(YEAR FROM COALESCE(paid_at, created_at)), " +
            "         EXTRACT(MONTH FROM COALESCE(paid_at, created_at)) " +
            "ORDER BY year, month",
            nativeQuery = true)
    List<Object[]> findMonthlyRevenue();
}
