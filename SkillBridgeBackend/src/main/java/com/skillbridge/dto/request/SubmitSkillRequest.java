package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;

import java.util.UUID;

/**
 * Request body for POST /api/skills/submit
 * Used by students, other_users AND businesses to suggest a new skill
 * not in the master list.
 *
 * Backend validation (in SkillService, before inserting to pending_skills):
 *   1. Trim whitespace and lowercase the name
 *   2. min 2 characters, max 100
 *   3. only letters, numbers, spaces, hyphens — no special chars
 *   4. check not already in skills table (case-insensitive) → 409 Conflict if found
 *   5. check not already in pending_skills with status='pending' → 409 Conflict if found
 *
 * Optional targetJobId:
 *   When a BUSINESS submits this from the post-job form, the in-flight
 *   job id is passed here so the admin's approval can automatically
 *   attach the new Skill to that job (via job_skills) — no second click
 *   needed. Always nullable; students / other_users leave it empty.
 */

@Data
public class SubmitSkillRequest {

    @NotBlank
    @Size(min = 2, max = 100)
    @Pattern(regexp = "^[a-zA-Z0-9 \\-]+$", message = "Skill name can only contain letters, numbers, spaces, and hyphens")
    private String skillName;

    /** Optional — see class-level comment. Null for student / other_user
     *  submissions and for business submissions made outside a job
     *  posting flow. */
    private UUID targetJobId;
}
