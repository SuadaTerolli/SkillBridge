package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import java.time.OffsetDateTime;
import java.util.UUID;
import com.skillbridge.model.PendingSkill;

/**
 * Pending skill response.
 *
 * Used by:
 *   - GET /api/admin/skills/pending  → admin review list
 *   - POST /api/skills/submit         → echo on a freshly submitted row
 *   - GET /api/skills/my/pending      → current user's still-pending submissions
 *
 * submittedBy / submittedByType / targetJobId are all nullable, mirroring
 * the entity — see PendingSkill class-level comment for why each can be
 * absent in different flows.
 *
 * submittedByName is filled by the service layer when the response is
 * built from {@link PendingSkill#fromEntity}; the convenience overload
 * with the extra name argument is used by the admin list endpoint, and
 * the no-arg overload is used everywhere else (the submitter already
 * knows their own name).
 */
@Data @Builder
public class PendingSkillResponse {
    private Integer id;
    private String name;
    private UUID submittedBy;
    private String submittedByType;
    private String submittedByName;
    private UUID targetJobId;
    private String status;
    private OffsetDateTime createdAt;

    public static PendingSkillResponse fromEntity(PendingSkill entity) {
        return fromEntity(entity, null);
    }

    public static PendingSkillResponse fromEntity(PendingSkill entity, String submittedByName) {
        return PendingSkillResponse.builder()
            .id(entity.getId())
            .name(entity.getName())
            .submittedBy(entity.getSubmittedBy())
            .submittedByType(entity.getSubmittedByType() == null
                    ? null
                    : entity.getSubmittedByType().name())
            .submittedByName(submittedByName)
            .targetJobId(entity.getTargetJobId())
            .status(entity.getStatus().name())
            .createdAt(entity.getCreatedAt())
            .build();
    }
}
