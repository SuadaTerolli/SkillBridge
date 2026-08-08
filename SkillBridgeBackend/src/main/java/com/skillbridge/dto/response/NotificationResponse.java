package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.time.OffsetDateTime;
import java.util.UUID;
import com.skillbridge.model.Notification;

/**
 * Notification response for GET /api/notifications.
 * Maps directly from Notification entity.
 */

@Data @Builder
public class NotificationResponse {
    private UUID id;
    private String type;
    private String title;
    private String message;
    private Boolean isRead;
    private String referenceType;
    private UUID referenceId;
    private OffsetDateTime createdAt;

    public static NotificationResponse fromEntity(Notification entity) {
        return NotificationResponse.builder()
            .id(entity.getId())
            .type(entity.getType().name())
            .title(entity.getTitle())
            .message(entity.getMessage())
            .isRead(entity.getIsRead())
            .referenceType(entity.getReferenceType() != null ? entity.getReferenceType().name() : null)
            .referenceId(entity.getReferenceId())
            .createdAt(entity.getCreatedAt())
            .build();
    }
}
