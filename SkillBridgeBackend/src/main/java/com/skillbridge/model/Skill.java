package com.skillbridge.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;

/**
 * JPA Entity for the "skills" table.
 *
 * Pre-seeded with many skills via skillbridge_seed_skills.sql.
 * Users can suggest new skills -> they go to PendingSkill first -> admin approves -> moved here.
 *
 * Note: id is Integer (SERIAL/auto-increment), not UUID.
 * Skill names are stored lowercase and trimmed. Case-insensitive unique index in DB.
 */

@Entity
@Table(name = "skills")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class Skill {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id", nullable = false)
    private Integer id;

    /** Skill name. Lowercase, trimmed, unique (case-insensitive via DB index). */
    @Column(name = "name", nullable = false, unique = true, length = 100)
    private String name;

    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        createdAt = OffsetDateTime.now();
        if (name != null) name = name.toLowerCase().trim();
    }
}
