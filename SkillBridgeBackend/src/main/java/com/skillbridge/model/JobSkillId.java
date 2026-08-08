package com.skillbridge.model;

import jakarta.persistence.Embeddable;
import lombok.*;
import java.io.Serializable;
import java.util.UUID;

/**
 * Composite PK for JobSkill: (job_id, skill_id).
 * TODO (Copilot): Same pattern as UserSkillId — implement @Embeddable + Serializable.
 */
@Embeddable
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @EqualsAndHashCode
public class JobSkillId implements Serializable {
    private UUID jobId;
    private Integer skillId;
}
