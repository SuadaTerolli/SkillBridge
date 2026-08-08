package com.skillbridge.dto.response;

import lombok.Builder;
import lombok.Data;
import com.skillbridge.model.Skill;

/**
 * Skill response DTO. Used in job listings, user profiles, search filters.
 * Static factory: fromEntity(Skill skill) — maps id and name.
 */

@Data @Builder
public class SkillResponse {
    private Integer id;
    private String name;

    public static SkillResponse fromEntity(Skill entity) {
        return SkillResponse.builder()
            .id(entity.getId())
            .name(entity.getName())
            .build();
    }
}
