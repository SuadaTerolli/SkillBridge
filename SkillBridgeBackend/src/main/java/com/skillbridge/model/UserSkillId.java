package com.skillbridge.model;

import jakarta.persistence.Embeddable;
import lombok.*;

import java.io.Serializable;
import java.util.UUID;

/**
 * Composite primary key class for the UserSkill entity.
 *
 * Composite primary key for the UserSkill entity: (user_id, skill_id).
 * JPA requires a separate @Embeddable class for composite keys.
 */

@Embeddable
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @EqualsAndHashCode
public class UserSkillId implements Serializable {
    private UUID userId;
    private Integer skillId;
}
