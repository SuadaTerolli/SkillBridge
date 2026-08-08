package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;
import com.skillbridge.model.Subscription;

/**
 * Subscription response for GET /api/subscriptions/me.
 * Shown on the user's billing/account page.
 *
 * isExpired: computed — currentPeriodEnd.isBefore(now())
 */

@Data @Builder
public class SubscriptionResponse {
    private UUID id;
    private String planType;
    private BigDecimal amount;
    private String currency;
    private String status;
    private String paymentProvider;
    private OffsetDateTime currentPeriodStart;
    private OffsetDateTime currentPeriodEnd;
    private Boolean isExpired; // computed
    /**
     * Set when the user has clicked Cancel — they still get to use the
     * service through currentPeriodEnd, after which they need to pick a
     * plan again. The frontend appends a "(cancelled — renew by this
     * date)" note next to the next-billing-date row when this is true.
     */
    private Boolean cancelAtPeriodEnd;
    private OffsetDateTime cancelledAt;
    private OffsetDateTime createdAt;

    public static SubscriptionResponse fromEntity(Subscription entity) {
        return SubscriptionResponse.builder()
            .id(entity.getId())
            .planType(entity.getPlanType().name())
            .amount(entity.getAmount())
            .currency(entity.getCurrency())
            .status(entity.getStatus().name())
            .paymentProvider(entity.getPaymentProvider().name())
            .currentPeriodStart(entity.getCurrentPeriodStart())
            .currentPeriodEnd(entity.getCurrentPeriodEnd())
            .isExpired(entity.getCurrentPeriodEnd().isBefore(OffsetDateTime.now()))
            .cancelAtPeriodEnd(Boolean.TRUE.equals(entity.getCancelAtPeriodEnd()))
            .cancelledAt(entity.getCancelledAt())
            .createdAt(entity.getCreatedAt())
            .build();
    }
}
