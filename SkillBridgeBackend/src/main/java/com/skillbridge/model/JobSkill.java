package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

/**
 * JPA Entity for the "job_skills" table.
 *
 * Links a job to the skills it requires or prefers.
 * Used by the OpenAI recommendation service to rank candidates.
 *
 * isRequired = true  -> skill is mandatory for this job
 * isRequired = false -> skill is nice-to-have, not mandatory
 *
 * When OpenAI compares user skills vs job skills:
 *   - Required skills missing -> large negative impact on ranking
 *   - Nice-to-have skills matching -> small positive impact
 */

@Entity
@Table(name = "job_skills")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class JobSkill {

    @EmbeddedId
    private JobSkillId id;

    @ManyToOne(fetch = FetchType.LAZY)
    @MapsId("jobId")
    @JoinColumn(name = "job_id")
    private Job job;

    @ManyToOne(fetch = FetchType.LAZY)
    @MapsId("skillId")
    @JoinColumn(name = "skill_id")
    private Skill skill;

    @Column(name = "is_required", nullable = false)
    private Boolean isRequired;

    @PrePersist
    protected void onCreate() { if (isRequired == null) isRequired = true; }
}
