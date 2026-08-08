package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Request body for POST /api/jobs
 * Only businesses with isActive = true can post jobs.
 * business_id is set from JWT — businesses cannot post on behalf of others.
 *
 * skillIds: list of skill IDs from the master skills table.
 * requiredSkillIds: subset of skillIds that are mandatory (isRequired = true).
 *   Skills in skillIds but NOT in requiredSkillIds → isRequired = false (nice-to-have).
 */

@Data
public class PostJobRequest {
    @NotBlank @Size(max = 255) private String title;
    @NotBlank private String description;
    private String requirements;

    /**
     * Job location. All three are OPTIONAL on the request — if any are blank,
     * JobServiceImpl falls back to the posting business's own city / country /
     * address. The frontend pre-fills them with the business's values so the
     * common case is "leave them as-is", and the rare case is "this job is in
     * a different place" (the user overwrites). Matches the spec: "autofilled
     * with infos of business itself, but user can overwrite them if he wants".
     */
    private String jobCity;
    private String jobCountry;
    private String jobAddress;

    /** Legacy single-line "location" — kept for old builds. New code uses
     *  the structured jobCity/jobCountry/jobAddress fields above. */
    private String location;
    private Boolean isRemote;

    /** Wage amount. Optional — volunteer / unpaid internship listings
     *  legitimately have no fixed wage; the DB column is nullable too. */
    @Positive private BigDecimal wageAmount;

    /** Values: 'hourly', 'daily', 'weekly', 'monthly', 'fixed', or
     *  null. wageType is OPTIONAL per the user's "make wage type not
     *  required" feedback — the service falls back to a sensible
     *  default (HOURLY) when the field is blank. */
    private String wageType;

    private String currency;
    private Short estimatedHoursPerWeek;
    private Integer estimatedDurationDays;
    private LocalDate startDate;
    private LocalDate deadline;

    /** IDs of all skills associated with this job (required + nice-to-have). */
    private List<Integer> skillIds;

    /** Subset of skillIds that are mandatory. Rest are nice-to-have. */
    private List<Integer> requiredSkillIds;
}
