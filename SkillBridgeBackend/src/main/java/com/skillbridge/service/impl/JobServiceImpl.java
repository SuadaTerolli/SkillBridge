package com.skillbridge.service.impl;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import lombok.RequiredArgsConstructor;
import com.skillbridge.service.JobService;
import com.skillbridge.service.NotificationService;
import com.skillbridge.repository.JobRepository;
import com.skillbridge.repository.JobApplicationRepository;
import com.skillbridge.repository.JobRequestRepository;
import com.skillbridge.repository.JobSkillRepository;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.SkillRepository;
import com.skillbridge.repository.SubscriptionRepository;
import com.skillbridge.dto.request.PostJobRequest;
import com.skillbridge.dto.request.UpdateJobStatusRequest;
import com.skillbridge.dto.response.BusinessPublicResponse;
import com.skillbridge.dto.response.JobApplicationResponse;
import com.skillbridge.dto.response.JobDetailResponse;
import com.skillbridge.dto.response.JobResponse;
import com.skillbridge.dto.response.SkillResponse;
import com.skillbridge.model.ApplicationStatus;
import com.skillbridge.model.Business;
import com.skillbridge.model.Job;
import com.skillbridge.model.JobApplication;
import com.skillbridge.model.JobRequest;
import com.skillbridge.model.JobSkill;
import com.skillbridge.model.JobSkillId;
import com.skillbridge.model.JobStatus;
import com.skillbridge.model.RequestStatus;
import com.skillbridge.model.Skill;
import com.skillbridge.model.UserType;
import com.skillbridge.model.WageType;
import com.skillbridge.model.WorkMode;
import com.skillbridge.exception.BadRequestException;
import com.skillbridge.exception.ConflictException;
import com.skillbridge.exception.ForbiddenException;
import com.skillbridge.exception.NotFoundException;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class JobServiceImpl implements JobService {

    private static final Logger log = LoggerFactory.getLogger(JobServiceImpl.class);

    private final JobRepository jobRepository;
    private final JobApplicationRepository jobApplicationRepository;
    private final JobRequestRepository jobRequestRepository;
    private final JobSkillRepository jobSkillRepository;
    private final BusinessRepository businessRepository;
    private final StudentRepository studentRepository;
    private final OtherUserRepository otherUserRepository;
    private final SkillRepository skillRepository;
    private final NotificationService notificationService;
    private final SubscriptionRepository subscriptionRepository;
    // Used by deleteJob() to NULL-out target_job_id on any pending skill
    // suggestion that was tied to the job we're about to remove. The
    // pending row itself is preserved so an admin can still approve /
    // reject the suggestion as a master-list skill.
    private final com.skillbridge.repository.PendingSkillRepository pendingSkillRepository;

    private List<SkillResponse> requiredSkillsFor(List<JobSkill> jobSkills) {
        return jobSkills.stream()
            .filter(js -> Boolean.TRUE.equals(js.getIsRequired()))
            .map(js -> skillRepository.findById(js.getId().getSkillId())
                .map(SkillResponse::fromEntity).orElse(null))
            .filter(Objects::nonNull)
            .collect(Collectors.toList());
    }

    private List<SkillResponse> niceToHaveSkillsFor(List<JobSkill> jobSkills) {
        return jobSkills.stream()
            .filter(js -> !Boolean.TRUE.equals(js.getIsRequired()))
            .map(js -> skillRepository.findById(js.getId().getSkillId())
                .map(SkillResponse::fromEntity).orElse(null))
            .filter(Objects::nonNull)
            .collect(Collectors.toList());
    }

    private JobResponse toJobResponse(Job job) {
        // Null-defensive: a single bad row used to torch the entire
        // /api/jobs/my-jobs stream (one orphan business_id, one missing
        // job_skill row, anything that threw inside this map call) and
        // the business saw an empty page even though their other 17
        // jobs were fine. Read with safe getters + a per-call try so
        // the caller (toJobResponseSafe) can null-skip bad rows.
        List<JobSkill> jobSkills;
        try {
            jobSkills = jobSkillRepository.findAllByIdJobId(job.getId());
        } catch (Exception ex) {
            log.warn("toJobResponse: skill lookup failed for job {} — {}",
                job.getId(), ex.getMessage());
            jobSkills = java.util.Collections.emptyList();
        }
        String businessName = null;
        String businessLogo = null;
        try {
            if (job.getBusiness() != null) {
                businessName = job.getBusiness().getBusinessName();
                businessLogo = job.getBusiness().getLogoUrl();
            }
        } catch (Exception ignore) {
            // Lazy-load proxy can throw if the FK is broken; fall back
            // to nulls and let the row render without business chrome.
        }
        return JobResponse.fromEntity(job,
            businessName,
            businessLogo,
            requiredSkillsFor(jobSkills),
            niceToHaveSkillsFor(jobSkills));
    }

    /** Tolerant wrapper around {@link #toJobResponse}: a single bad row
     *  is logged and returned as null so the caller can {@code filter(Objects::nonNull)}
     *  and still emit the other rows. Used by every endpoint that returns
     *  a LIST of jobs — list endpoints should never 500 because one row
     *  has malformed data. */
    private JobResponse toJobResponseSafe(Job job) {
        try {
            return toJobResponse(job);
        } catch (Exception ex) {
            log.error("toJobResponseSafe: failed for job {} — {}",
                job != null ? job.getId() : "null", ex.toString());
            return null;
        }
    }

    private JobApplicationResponse toApplicationResponse(JobApplication app) {
        String firstName = null, lastName = null, avatarUrl = null;
        if (app.getApplicantType() == UserType.STUDENT) {
            var s = studentRepository.findById(app.getApplicantId()).orElse(null);
            if (s != null) {
                firstName = s.getFirstName();
                lastName = s.getLastName();
                avatarUrl = s.getAvatarUrl();
            }
        } else if (app.getApplicantType() == UserType.OTHER_USER) {
            var u = otherUserRepository.findById(app.getApplicantId()).orElse(null);
            if (u != null) {
                firstName = u.getFirstName();
                lastName = u.getLastName();
                avatarUrl = u.getAvatarUrl();
            }
        }
        // Null-defensive reads — the lazy Job / Business proxies were
        // throwing LazyInitializationException on the apply flow when
        // the calling method didn't hold an active session.
        String jobTitle = null;
        String businessName = null;
        try {
            if (app.getJob() != null) {
                jobTitle = app.getJob().getTitle();
                if (app.getJob().getBusiness() != null) {
                    businessName = app.getJob().getBusiness().getBusinessName();
                }
            }
        } catch (Exception ignore) { /* leave nulls if proxies unreachable */ }
        return JobApplicationResponse.fromEntity(app,
            jobTitle,
            businessName,
            firstName, lastName, avatarUrl, null);
    }

    /**
     * Resolve a worker's display name + role label for notification copy.
     * Returns something like "Student Viola Zeneli" or "User John Doe"
     * — used by every notification message so the recipient sees who
     * the row is about instead of the generic "User accepted your job
     * request". Never throws — falls back to "Someone" if the row
     * isn't found.
     */
    private String workerDisplayName(UUID userId, UserType type) {
        if (userId == null || type == null) return "Someone";
        String first = null, last = null;
        try {
            if (type == UserType.STUDENT) {
                var s = studentRepository.findById(userId).orElse(null);
                if (s != null) { first = s.getFirstName(); last = s.getLastName(); }
            } else if (type == UserType.OTHER_USER) {
                var u = otherUserRepository.findById(userId).orElse(null);
                if (u != null) { first = u.getFirstName(); last = u.getLastName(); }
            }
        } catch (Exception ignore) { /* leave nulls */ }
        String label = type == UserType.STUDENT ? "Student"
                     : type == UserType.OTHER_USER ? "User"
                     : "Someone";
        String name = ((first == null ? "" : first) + " "
                    + (last == null ? "" : last)).trim();
        return name.isEmpty() ? label : (label + " " + name);
    }

    /**
     * Resolve a business's display name for notification copy. Returns
     * the business name in quotes, e.g. {@code "Acme Inc"}, or a
     * generic "A business" fallback if we can't find the row.
     */
    private String businessDisplayName(UUID businessId) {
        if (businessId == null) return "A business";
        try {
            var b = businessRepository.findById(businessId).orElse(null);
            if (b != null && b.getBusinessName() != null
                    && !b.getBusinessName().isBlank()) {
                return b.getBusinessName();
            }
        } catch (Exception ignore) { /* leave default */ }
        return "A business";
    }

    /** Best-effort job title fetch — used by notification copy so the
     *  message reads like 'Your "Frontend dev" job request was accepted'. */
    private String jobTitleSafe(Job job) {
        if (job == null) return "your job";
        try { return job.getTitle() != null ? job.getTitle() : "your job"; }
        catch (Exception ignore) { return "your job"; }
    }

    /**
     * Map a {@link JobRequest} to its response DTO, enriching with the
     * job title + status, the sending business's name + logo, and the
     * target worker's name + avatar so both the business and worker
     * UIs can render a single shared card layout without further
     * round-trips. Mirrors {@link #toApplicationResponse}.
     */
    private com.skillbridge.dto.response.JobRequestResponse toJobRequestResponse(JobRequest req) {
        String jobTitle = req.getJob() != null ? req.getJob().getTitle() : null;
        String jobStatus = req.getJob() != null && req.getJob().getStatus() != null
            ? req.getJob().getStatus().name() : null;

        String businessName = null, businessLogoUrl = null;
        if (req.getBusiness() != null) {
            businessName = req.getBusiness().getBusinessName();
            businessLogoUrl = req.getBusiness().getLogoUrl();
        }

        String firstName = null, lastName = null, avatarUrl = null;
        if (req.getRequestedUserType() == UserType.STUDENT) {
            var s = studentRepository.findById(req.getRequestedUserId()).orElse(null);
            if (s != null) {
                firstName = s.getFirstName();
                lastName = s.getLastName();
                avatarUrl = s.getAvatarUrl();
            }
        } else if (req.getRequestedUserType() == UserType.OTHER_USER) {
            var u = otherUserRepository.findById(req.getRequestedUserId()).orElse(null);
            if (u != null) {
                firstName = u.getFirstName();
                lastName = u.getLastName();
                avatarUrl = u.getAvatarUrl();
            }
        }

        return com.skillbridge.dto.response.JobRequestResponse.fromEntity(
            req, jobTitle, jobStatus, businessName, businessLogoUrl,
            firstName, lastName, avatarUrl);
    }

    @Override
    @Transactional(readOnly = true)
    public List<JobResponse> listPublicJobs(
            String city, String wageType, String businessName,
            List<Integer> skillIds, UUID businessId) {
        // Only OPEN jobs are listed on the worker-side jobs home.
        // Once a job is accepted by someone and flips to IN_PROGRESS
        // (or later COMPLETED / CANCELLED) it disappears from this
        // list — the worker can't apply to it anymore so showing it
        // is just noise.
        //
        // NOTE: we DELIBERATELY do NOT also filter on `deadline >= today`
        // here. The user reported that the jobs page was showing "no
        // jobs available" — the cause was perfectly valid OPEN jobs
        // whose deadlines had quietly slid into the past being hidden
        // by the previous helper. A worker still benefits from seeing
        // those (and the apply endpoint will tell them when a deadline
        // has truly passed). If the business wants a job hidden they
        // should mark it CANCELLED / IN_PROGRESS instead.
        List<Job> jobs = jobRepository.findAll().stream()
            .filter(j -> j.getStatus() == JobStatus.OPEN)
            .collect(Collectors.toList());

        if (city != null && !city.isBlank()) {
            String lc = city.toLowerCase();
            jobs = jobs.stream()
                .filter(j -> j.getJobCity() != null && j.getJobCity().toLowerCase().contains(lc))
                .collect(Collectors.toList());
        }
        if (wageType != null && !wageType.isBlank()) {
            String wt = wageType.toUpperCase();
            jobs = jobs.stream()
                .filter(j -> j.getWageType() != null && j.getWageType().name().equals(wt))
                .collect(Collectors.toList());
        }
        if (businessName != null && !businessName.isBlank()) {
            String lc = businessName.toLowerCase();
            jobs = jobs.stream()
                .filter(j -> j.getBusiness().getBusinessName() != null
                    && j.getBusiness().getBusinessName().toLowerCase().contains(lc))
                .collect(Collectors.toList());
        }
        if (businessId != null) {
            // Restrict to a single business's listings. Used by the
            // student-side "View this business's jobs" page.
            jobs = jobs.stream()
                .filter(j -> j.getBusiness() != null
                    && businessId.equals(j.getBusiness().getId()))
                .collect(Collectors.toList());
        }
        if (skillIds != null && !skillIds.isEmpty()) {
            Set<UUID> matchingIds = new HashSet<>(
                jobRepository.findJobIdsHavingAllSkills(skillIds, skillIds.size()));
            jobs = jobs.stream().filter(j -> matchingIds.contains(j.getId())).collect(Collectors.toList());
        }

        return jobs.stream()
            .map(this::toJobResponseSafe)
            .filter(Objects::nonNull)
            .collect(Collectors.toList());
    }

    @Override
    @Transactional(readOnly = true)
    public List<JobResponse> getUserJobHistory(UUID userId, String userType) {
        // Every job the user was ACCEPTED for that is currently
        // IN_PROGRESS or COMPLETED. Joined via JobApplication so we
        // include both completed work (assignedUserId set) and live
        // work the business hasn't marked complete yet.
        if (userType == null) return java.util.Collections.emptyList();
        UserType uType;
        try {
            uType = UserType.valueOf(userType.toUpperCase());
        } catch (IllegalArgumentException e) {
            return java.util.Collections.emptyList();
        }
        return jobApplicationRepository
            .findAllByApplicantIdAndApplicantType(userId, uType).stream()
            .filter(a -> a.getStatus() == ApplicationStatus.ACCEPTED)
            .map(JobApplication::getJob)
            .filter(Objects::nonNull)
            .filter(j -> j.getStatus() == JobStatus.IN_PROGRESS
                      || j.getStatus() == JobStatus.COMPLETED)
            // Deduplicate by job id in case the same job ends up
            // referenced via multiple application rows (shouldn't
            // happen in practice — unique constraint — but cheap).
            .collect(Collectors.toMap(Job::getId, j -> j, (a, b) -> a))
            .values().stream()
            .map(this::toJobResponseSafe)
            .filter(Objects::nonNull)
            .collect(Collectors.toList());
    }

    @Override
    @Transactional(readOnly = true)
    public JobDetailResponse getJobDetail(UUID jobId, UUID requesterId, String requesterType) {
        // @Transactional keeps the Hibernate session open for the
        // duration of this method so the lazy `job.getBusiness()` proxy
        // can be initialised when BusinessPublicResponse.fromEntity
        // reads its fields. Without this the controller returned a 500
        // ("LazyInitializationException: Could not initialize proxy
        // [com.skillbridge.model.Business#…] - no session").
        Job job = jobRepository.findById(jobId)
            .orElseThrow(() -> new NotFoundException("Job not found"));

        boolean isOwner = "business".equals(requesterType)
            && job.getBusiness().getId().equals(requesterId);
        // The assigned worker can ALWAYS see their own job — even after
        // it goes to IN_PROGRESS / COMPLETED — so the worker-side
        // "My jobs" page can render the detail screen.
        boolean isAssignedWorker = job.getAssignedUserId() != null
            && job.getAssignedUserId().equals(requesterId);

        if (job.getStatus() != JobStatus.OPEN && !isOwner && !isAssignedWorker) {
            throw new ForbiddenException("Job is not available");
        }

        List<JobSkill> jobSkills = jobSkillRepository.findAllByIdJobId(jobId);
        BusinessPublicResponse businessResponse = BusinessPublicResponse.fromEntity(
            job.getBusiness(), List.of(), null, 0);

        Integer applicantCount = null;
        String userApplicationStatus = null;
        if (isOwner) {
            applicantCount = jobApplicationRepository.findAllByJobId(jobId).size();
        } else if (requesterId != null) {
            userApplicationStatus = jobApplicationRepository
                .findByJobIdAndApplicantId(jobId, requesterId)
                .map(a -> a.getStatus().name())
                .orElse(null);
        }

        // Enrich with assigned worker name/avatar so the UI can render
        // "Assigned to <name>" without a second public-profile fetch.
        String assignedFirstName = null;
        String assignedLastName = null;
        String assignedAvatarUrl = null;
        if (job.getAssignedUserId() != null && job.getAssignedUserType() != null) {
            UUID uid = job.getAssignedUserId();
            if (job.getAssignedUserType() == UserType.STUDENT) {
                var s = studentRepository.findById(uid).orElse(null);
                if (s != null) {
                    assignedFirstName = s.getFirstName();
                    assignedLastName = s.getLastName();
                    assignedAvatarUrl = s.getAvatarUrl();
                }
            } else if (job.getAssignedUserType() == UserType.OTHER_USER) {
                var u = otherUserRepository.findById(uid).orElse(null);
                if (u != null) {
                    assignedFirstName = u.getFirstName();
                    assignedLastName = u.getLastName();
                    assignedAvatarUrl = u.getAvatarUrl();
                }
            }
        }

        return JobDetailResponse.fromEntity(job, businessResponse,
            requiredSkillsFor(jobSkills), niceToHaveSkillsFor(jobSkills),
            applicantCount, userApplicationStatus,
            assignedFirstName, assignedLastName, assignedAvatarUrl);
    }

    @Override
    @Transactional
    public JobResponse postJob(UUID businessId, PostJobRequest request) {
        // ─── @Transactional rationale ───
        // The previous version was annotation-less, which meant
        // `jobRepository.save(job)` committed in its own short
        // transaction and then EACH `jobSkillRepository.save(js)` ran
        // in its own short transaction. A subtle quirk in any of those
        // sub-saves (constraint violation, lazy-load failure, anything
        // throwing AFTER the controller had already buffered the
        // response) left a "ghost" job: the response carried an id but
        // the row never persisted, which is exactly the user's report
        // ("popup says posted, but GET /api/jobs/{id} says not found").
        // Wrapping the whole method in a single transaction means
        // either EVERYTHING commits together or NOTHING does — the
        // response can't reference a job that isn't really in the DB.
        log.info("postJob: businessId={} title='{}'", businessId,
            request != null ? request.getTitle() : null);

        Business business = businessRepository.findById(businessId)
            .orElseThrow(() -> new NotFoundException("Business not found"));
        if (!Boolean.TRUE.equals(business.getIsActive())) {
            throw new ForbiddenException("Business account is not active");
        }

        // wageType is now OPTIONAL. Default to HOURLY when blank so
        // older clients (and unpaid / volunteer listings that don't
        // care about the wage cadence) still post successfully.
        WageType wt = isBlank(request.getWageType())
            ? WageType.HOURLY
            : WageType.valueOf(request.getWageType().toUpperCase());
        WorkMode workMode = Boolean.TRUE.equals(request.getIsRemote()) ? WorkMode.REMOTE : WorkMode.ONSITE;

        // City / country / address: prefer the (overrideable) request value;
        // fall back to the posting business's own profile values when blank.
        // This implements the "autofill, but allow overwrite" spec — the
        // frontend pre-fills these fields with the business's location and
        // sends whatever the user submits.
        String jobCity = isBlank(request.getJobCity())
            ? business.getBusinessCity() : request.getJobCity();
        String jobCountry = isBlank(request.getJobCountry())
            ? business.getBusinessCountry() : request.getJobCountry();
        String jobAddress = isBlank(request.getJobAddress())
            ? business.getAddress() : request.getJobAddress();

        Job job = Job.builder()
            .business(business)
            .title(request.getTitle())
            .description(request.getDescription())
            .requirements(request.getRequirements())
            .jobCity(jobCity)
            .jobCountry(jobCountry)
            .jobAddress(jobAddress)
            .workMode(workMode)
            .wageAmount(request.getWageAmount())
            .wageType(wt)
            .currency(request.getCurrency())
            .estimatedHoursPerWeek(request.getEstimatedHoursPerWeek())
            .estimatedDurationDays(request.getEstimatedDurationDays())
            .startDate(request.getStartDate())
            .deadline(request.getDeadline())
            .status(JobStatus.OPEN)
            .build();
        // saveAndFlush forces Hibernate to push the INSERT to the DB
        // immediately (instead of queuing it in the persistence context
        // until transaction commit). This + @Transactional on the
        // method = a single atomic write the next GET will see.
        job = jobRepository.saveAndFlush(job);
        log.info("postJob: saved job id={} businessId={} status={}",
            job.getId(), business.getId(), job.getStatus());

        if (request.getSkillIds() != null && !request.getSkillIds().isEmpty()) {
            Set<Integer> requiredIds = request.getRequiredSkillIds() != null
                ? new HashSet<>(request.getRequiredSkillIds()) : Set.of();
            int saved = 0;
            for (Integer skillId : request.getSkillIds()) {
                Skill skill = skillRepository.findById(skillId).orElse(null);
                if (skill == null) {
                    log.warn("postJob: skillId={} not found, skipping", skillId);
                    continue;
                }
                // EmbeddedId MUST be pre-instantiated — with @MapsId on
                // the job/skill associations Hibernate copies the
                // parent IDs into JobSkillId.jobId/skillId via
                // reflection on the setter, and the setter target has
                // to exist for that reflection call to succeed.
                try {
                    JobSkill js = JobSkill.builder()
                        .id(new JobSkillId(job.getId(), skillId))
                        .job(job)
                        .skill(skill)
                        .isRequired(requiredIds.contains(skillId))
                        .build();
                    jobSkillRepository.save(js);
                    saved++;
                } catch (Exception skillEx) {
                    // Don't let a single bad skill row torch the whole
                    // job post. Log it so we can investigate, and keep
                    // going — the job itself is the important part,
                    // skills can be re-edited later.
                    log.error("postJob: failed to save JobSkill jobId={} skillId={}: {}",
                        job.getId(), skillId, skillEx.getMessage(), skillEx);
                }
            }
            log.info("postJob: saved {} JobSkill row(s) for job {}", saved, job.getId());
        }

        // Verification — confirm the row is genuinely retrievable
        // before we return a response. If somehow the save didn't
        // actually commit (subtle Hibernate / pool issue), we'd rather
        // throw here than return a phantom id the next GET would 404
        // on. With @Transactional + saveAndFlush this should never
        // trip; the log line above only fires on the unhappy path.
        if (jobRepository.findById(job.getId()).isEmpty()) {
            log.error("postJob: VERIFICATION FAILED — job id={} not visible after save",
                job.getId());
            throw new IllegalStateException(
                "Job was not persisted. Please retry — if this keeps happening "
                + "the backend logs will show why.");
        }

        return toJobResponse(job);
    }

    @Override
    public JobResponse updateJob(UUID jobId, UUID businessId, PostJobRequest request) {
        Job job = jobRepository.findById(jobId)
            .orElseThrow(() -> new NotFoundException("Job not found"));
        if (!job.getBusiness().getId().equals(businessId)) {
            throw new ForbiddenException("You do not own this job");
        }
        if (job.getStatus() != JobStatus.OPEN) {
            throw new BadRequestException("Only open jobs can be edited");
        }

        // wageType is OPTIONAL on update too — default to HOURLY when
        // blank, same fallback used in createJob above.
        WageType wt = isBlank(request.getWageType())
            ? WageType.HOURLY
            : WageType.valueOf(request.getWageType().toUpperCase());
        WorkMode workMode = Boolean.TRUE.equals(request.getIsRemote()) ? WorkMode.REMOTE : WorkMode.ONSITE;

        job.setTitle(request.getTitle());
        job.setDescription(request.getDescription());
        job.setRequirements(request.getRequirements());
        job.setWorkMode(workMode);
        job.setWageAmount(request.getWageAmount());
        job.setWageType(wt);
        job.setCurrency(request.getCurrency());
        job.setEstimatedHoursPerWeek(request.getEstimatedHoursPerWeek());
        job.setEstimatedDurationDays(request.getEstimatedDurationDays());
        job.setStartDate(request.getStartDate());
        job.setDeadline(request.getDeadline());

        // Replace skill associations if provided
        if (request.getSkillIds() != null) {
            jobSkillRepository.deleteAllByIdJobId(job.getId());
            Set<Integer> requiredIds = request.getRequiredSkillIds() != null
                ? new HashSet<>(request.getRequiredSkillIds()) : Set.of();
            for (Integer skillId : request.getSkillIds()) {
                Skill skill = skillRepository.findById(skillId).orElse(null);
                if (skill == null) continue;
                // Same EmbeddedId pre-instantiation as createJob above —
                // without it Hibernate's @MapsId reflection on the setter
                // NPEs because the JobSkillId target object doesn't exist.
                JobSkill js = JobSkill.builder()
                    .id(new JobSkillId(job.getId(), skillId))
                    .job(job)
                    .skill(skill)
                    .isRequired(requiredIds.contains(skillId))
                    .build();
                jobSkillRepository.save(js);
            }
        }

        job = jobRepository.save(job);
        return toJobResponse(job);
    }

    /**
     * Delete a job permanently. Allowed for OPEN and CANCELLED jobs —
     * the user explicitly asked for both states to be deletable (the
     * old rule of "OPEN only" left CANCELLED listings stuck on the
     * business's "My jobs" page with no way to clear them).
     *
     * IN_PROGRESS and COMPLETED stay non-deletable: there's an
     * assigned worker (and possibly reviews) attached, and the
     * platform's audit trail / star average depends on those rows
     * staying intact. If a business wants to back out of an
     * IN_PROGRESS engagement, that goes through the existing
     * cancellation flow first, then this delete becomes available.
     *
     * Cleanup performed before the job row is removed (the underlying
     * FKs do NOT cascade — they're {@code NOT NULL} pointers, which
     * is what was making the delete fail silently with a constraint
     * violation):
     *   1. job_skills rows for this job
     *   2. job_applications rows for this job (only meaningful for
     *      an OPEN delete — CANCELLED already swept these)
     *   3. job_requests rows for this job (same as above)
     *   4. pending_skills.target_job_id set to NULL so the
     *      admin-review row survives but no longer dangles
     */
    @Override
    @Transactional
    public void deleteJob(UUID jobId, UUID businessId) {
        Job job = jobRepository.findById(jobId)
            .orElseThrow(() -> new NotFoundException("Job not found"));
        if (!job.getBusiness().getId().equals(businessId)) {
            throw new ForbiddenException("You do not own this job");
        }
        JobStatus status = job.getStatus();
        if (status != JobStatus.OPEN && status != JobStatus.CANCELLED) {
            throw new BadRequestException(
                "Only open or cancelled jobs can be deleted. "
                    + "This job is " + status.name().toLowerCase().replace('_', ' ') + ".");
        }

        // 1) job_skills — always present, even on a CANCELLED job
        //    (the cancellation flow only sweeps applications + requests).
        jobSkillRepository.deleteAllByIdJobId(jobId);

        // 2) job_applications — strictly only matter for OPEN deletes
        //    (CANCELLED already cleared them). deleteAll is a no-op if
        //    the list is empty so no extra guard needed.
        List<JobApplication> apps = jobApplicationRepository.findAllByJobId(jobId);
        if (!apps.isEmpty()) jobApplicationRepository.deleteAll(apps);

        // 3) job_requests — same story.
        List<JobRequest> reqs = jobRequestRepository.findAllByJobId(jobId);
        if (!reqs.isEmpty()) jobRequestRepository.deleteAll(reqs);

        // 4) pending_skills.target_job_id → NULL. Single bulk UPDATE,
        //    safe to call even when no rows match.
        pendingSkillRepository.clearTargetJobId(jobId);

        jobRepository.delete(job);
    }

    @Override
    @Transactional
    public JobResponse updateJobStatus(UUID jobId, UUID businessId, UpdateJobStatusRequest request) {
        Job job = jobRepository.findById(jobId)
            .orElseThrow(() -> new NotFoundException("Job not found"));
        if (!job.getBusiness().getId().equals(businessId)) {
            throw new ForbiddenException("You do not own this job");
        }

        JobStatus current = job.getStatus();
        JobStatus next = JobStatus.valueOf(request.getStatus().toUpperCase());

        boolean valid =
            (current == JobStatus.OPEN && next == JobStatus.IN_PROGRESS) ||
            (current == JobStatus.OPEN && next == JobStatus.CANCELLED) ||
            (current == JobStatus.IN_PROGRESS && next == JobStatus.COMPLETED);

        if (!valid) {
            throw new BadRequestException("Invalid status transition: " + current + " -> " + next);
        }

        job.setStatus(next);

        // OPEN → IN_PROGRESS via the manual status PATCH (not via the
        // acceptApplication path, which already cleans up): wipe out
        // every remaining application + request so a worker doesn't
        // see a "still pending" application on their dashboard for a
        // job that's been filled by someone outside the platform.
        if (current == JobStatus.OPEN && next == JobStatus.IN_PROGRESS) {
            String bizName = businessDisplayName(businessId);
            String jobTitle = jobTitleSafe(job);
            List<JobApplication> apps = jobApplicationRepository.findAllByJobId(jobId);
            for (JobApplication a : apps) {
                notificationService.sendNotification(
                    a.getApplicantId(), a.getApplicantType().name().toLowerCase(),
                    "job_application_rejected", "Listing filled",
                    bizName + " filled the \"" + jobTitle
                        + "\" role — your application is no longer active.",
                    "job_application", a.getId());
            }
            if (!apps.isEmpty()) jobApplicationRepository.deleteAll(apps);

            List<JobRequest> reqs = jobRequestRepository
                .findAllByJobIdAndStatus(jobId, RequestStatus.PENDING);
            for (JobRequest r : reqs) {
                notificationService.sendNotification(
                    r.getRequestedUserId(), r.getRequestedUserType().name().toLowerCase(),
                    "job_request_cancelled", "Job request cancelled",
                    "The business filled the role they invited you for.",
                    "job_request", r.getId());
            }
            if (!reqs.isEmpty()) jobRequestRepository.deleteAll(reqs);
        }

        if (next == JobStatus.CANCELLED) {
            // Clear out every pending application + request — the job
            // is no longer hiring, so leaving those rows around just
            // clutters the workers' "my applications" list and the
            // business's "sent requests" list. Notify each owner first
            // so the FK reference in their notification payload is
            // still valid.
            List<JobApplication> apps = jobApplicationRepository.findAllByJobId(jobId);
            String bizName = businessDisplayName(businessId);
            String jobTitle = jobTitleSafe(job);
            for (JobApplication a : apps) {
                notificationService.sendNotification(
                    a.getApplicantId(), a.getApplicantType().name().toLowerCase(),
                    "job_application_rejected", "Listing closed",
                    bizName + " closed the \"" + jobTitle
                        + "\" listing before assigning anyone — your "
                        + "application is no longer active.",
                    "job_application", a.getId());
            }
            if (!apps.isEmpty()) jobApplicationRepository.deleteAll(apps);

            List<JobRequest> requests = jobRequestRepository
                .findAllByJobIdAndStatus(jobId, RequestStatus.PENDING);
            for (JobRequest r : requests) {
                notificationService.sendNotification(
                    r.getRequestedUserId(), r.getRequestedUserType().name().toLowerCase(),
                    "job_request_cancelled", "Job request cancelled",
                    "The business closed the listing they invited you for.",
                    "job_request", r.getId());
            }
            if (!requests.isEmpty()) jobRequestRepository.deleteAll(requests);
        }

        if (next == JobStatus.COMPLETED) {
            // Use the already-stamped assigned worker if the body
            // doesn't carry one — acceptApplication() / respondToJobRequest()
            // both set assignedUserId at IN_PROGRESS time, so callers no
            // longer have to remember to send the same fields again.
            UUID assignedId = request.getAssignedUserId() != null
                ? request.getAssignedUserId() : job.getAssignedUserId();
            String assignedTypeRaw = request.getAssignedUserType() != null
                ? request.getAssignedUserType()
                : (job.getAssignedUserType() != null
                    ? job.getAssignedUserType().name() : null);
            if (assignedId == null || assignedTypeRaw == null) {
                throw new BadRequestException(
                    "assignedUserId and assignedUserType are required when completing a job");
            }
            job.setAssignedUserId(assignedId);
            job.setAssignedUserType(UserType.valueOf(assignedTypeRaw.toUpperCase()));
            job.setCompletedAt(OffsetDateTime.now());
            notificationService.sendNotification(
                assignedId, assignedTypeRaw,
                "job_completed", "Job marked as completed",
                businessDisplayName(businessId)
                    + " marked your \"" + jobTitleSafe(job)
                    + "\" job as completed. You can now leave them a review!",
                "job", jobId);
        }

        job = jobRepository.save(job);
        return toJobResponse(job);
    }

    @Override
    @Transactional
    public JobApplicationResponse applyToJob(UUID jobId, UUID applicantId, String applicantType) {
        Job job = jobRepository.findById(jobId)
            .orElseThrow(() -> new NotFoundException("Job not found"));
        if (job.getStatus() != JobStatus.OPEN) {
            throw new BadRequestException("Job is not open for applications");
        }
        if (job.getDeadline() != null && job.getDeadline().isBefore(LocalDate.now())) {
            throw new BadRequestException("Application deadline has passed");
        }
        if (jobApplicationRepository.findByJobIdAndApplicantId(jobId, applicantId).isPresent()) {
            throw new ConflictException("You have already applied to this job");
        }

        UserType uType = UserType.valueOf(applicantType.toUpperCase());
        if (uType == UserType.STUDENT) {
            studentRepository.findById(applicantId)
                .filter(s -> Boolean.TRUE.equals(s.getIsActive()))
                .orElseThrow(() -> new ForbiddenException("Student account is not active"));
        } else if (uType == UserType.OTHER_USER) {
            otherUserRepository.findById(applicantId)
                .filter(u -> Boolean.TRUE.equals(u.getIsActive()))
                .orElseThrow(() -> new ForbiddenException("Account is not active"));
        }

        JobApplication app = JobApplication.builder()
            .job(job)
            .applicantId(applicantId)
            .applicantType(uType)
            .status(ApplicationStatus.PENDING)
            .build();
        app = jobApplicationRepository.save(app);

        notificationService.sendNotification(
            job.getBusiness().getId(), "BUSINESS",
            "job_application_received",
            "New application received",
            workerDisplayName(applicantId, uType)
                + " applied for your \"" + jobTitleSafe(job) + "\" job.",
            "job_application", app.getId());

        return toApplicationResponse(app);
    }

    @Override
    @Transactional
    public JobApplicationResponse acceptApplication(UUID jobId, UUID applicationId, UUID businessId) {
        Job job = jobRepository.findById(jobId)
            .orElseThrow(() -> new NotFoundException("Job not found"));
        if (!job.getBusiness().getId().equals(businessId)) {
            throw new ForbiddenException("You do not own this job");
        }

        JobApplication accepted = jobApplicationRepository.findById(applicationId)
            .orElseThrow(() -> new NotFoundException("Application not found"));
        // Sanity check — the accepted application must actually belong
        // to this job. Without this guard a business could PUT a random
        // application id from another of their jobs and corrupt state.
        if (accepted.getJob() == null
            || !jobId.equals(accepted.getJob().getId())) {
            throw new BadRequestException("Application does not belong to this job");
        }
        accepted.setStatus(ApplicationStatus.ACCEPTED);
        accepted.setRespondedAt(OffsetDateTime.now());
        jobApplicationRepository.save(accepted);

        // ── 1. Gather every OTHER application on this job ──
        // The job is now "taken". Per product spec, we DELETE the other
        // pending applications outright (the worker only ever sees their
        // applications as a list of jobs they're still in the running
        // for, so a "rejected" row is just clutter). The accepted
        // application stays — that row is what links the assigned
        // worker to the job for the rest of its lifecycle.
        List<JobApplication> otherApplications = jobApplicationRepository
            .findAllByJobId(jobId).stream()
            .filter(a -> !a.getId().equals(applicationId))
            .collect(Collectors.toList());

        // ── 2. Gather every OTHER pending JobRequest on this job ──
        // If the business had also INVITED specific workers via
        // "Request for Job", those invites no longer make sense once
        // the job is filled. Same treatment as applications: notify,
        // then delete so they don't clutter the workers' inbox or the
        // business's "sent requests" view.
        List<JobRequest> otherRequests = jobRequestRepository
            .findAllByJobIdAndStatus(jobId, RequestStatus.PENDING).stream()
            .collect(Collectors.toList());

        // ── 3. Notify everyone BEFORE deleting their row ──
        // Each notification stores the application/request id as a
        // payload entity; if we delete first the FK link breaks. The
        // accepted notification is sent here too so the assigned
        // worker hears about it before the page re-renders.
        String bizDisplay = businessDisplayName(businessId);
        String jobTitle = jobTitleSafe(job);
        notificationService.sendNotification(
            accepted.getApplicantId(), accepted.getApplicantType().name().toLowerCase(),
            "job_application_accepted", "Application accepted",
            bizDisplay + " accepted your application for \"" + jobTitle
                + "\". The job is yours — head to it to get started!",
            "job_application", applicationId);

        for (JobApplication other : otherApplications) {
            notificationService.sendNotification(
                other.getApplicantId(), other.getApplicantType().name().toLowerCase(),
                "job_application_rejected", "Application not selected",
                bizDisplay + " filled the \"" + jobTitle
                    + "\" role with another candidate. "
                    + "Your application is no longer active.",
                "job_application", other.getId());
        }
        for (JobRequest cancelledReq : otherRequests) {
            notificationService.sendNotification(
                cancelledReq.getRequestedUserId(),
                cancelledReq.getRequestedUserType().name().toLowerCase(),
                "job_request_cancelled", "Job request cancelled",
                bizDisplay + " filled the \"" + jobTitle
                    + "\" role they invited you for. "
                    + "The invite is no longer active.",
                "job_request", cancelledReq.getId());
        }

        // ── 4. Delete the other apps + requests ──
        // Safe now that the notifications have been queued. deleteAll
        // batches the SQL into a single statement per repository.
        if (!otherApplications.isEmpty()) {
            jobApplicationRepository.deleteAll(otherApplications);
        }
        if (!otherRequests.isEmpty()) {
            jobRequestRepository.deleteAll(otherRequests);
        }

        // ── 5. Move the job from OPEN to IN_PROGRESS ──
        // Other students can no longer apply AND the business gets the
        // "Mark as Completed" button on the job detail screen (the
        // frontend only renders that button when job.status ===
        // 'IN_PROGRESS').
        if (job.getStatus() == JobStatus.OPEN) {
            job.setStatus(JobStatus.IN_PROGRESS);
            // Stamp the assigned user on the job entity NOW (not later
            // at COMPLETED time) so the business + worker UIs can both
            // address each other immediately — important for the
            // "View worker profile" pill and for future review eligibility.
            job.setAssignedUserId(accepted.getApplicantId());
            job.setAssignedUserType(accepted.getApplicantType());
            jobRepository.save(job);
        }

        return toApplicationResponse(accepted);
    }

    @Override
    @Transactional
    public void rejectApplication(UUID jobId, UUID applicationId, UUID businessId) {
        Job job = jobRepository.findById(jobId)
            .orElseThrow(() -> new NotFoundException("Job not found"));
        if (!job.getBusiness().getId().equals(businessId)) {
            throw new ForbiddenException("You do not own this job");
        }

        JobApplication app = jobApplicationRepository.findById(applicationId)
            .orElseThrow(() -> new NotFoundException("Application not found"));
        app.setStatus(ApplicationStatus.REJECTED);
        app.setRespondedAt(OffsetDateTime.now());
        jobApplicationRepository.save(app);

        notificationService.sendNotification(
            app.getApplicantId(), app.getApplicantType().name().toLowerCase(),
            "job_application_rejected", "Application not selected",
            businessDisplayName(businessId)
                + " didn't move forward with your application for \""
                + jobTitleSafe(job) + "\".",
            "job_application", applicationId);
    }

    @Override
    @Transactional
    public void sendJobRequest(UUID jobId, UUID businessId, UUID targetUserId, String targetUserType) {
        Job job = jobRepository.findById(jobId)
            .orElseThrow(() -> new NotFoundException("Job not found"));
        if (!job.getBusiness().getId().equals(businessId)) {
            throw new ForbiddenException("You do not own this job");
        }
        if (job.getStatus() != JobStatus.OPEN) {
            throw new BadRequestException("Job is not open");
        }
        if (jobRequestRepository.findByJobIdAndRequestedUserId(jobId, targetUserId).isPresent()) {
            throw new ConflictException("A request already exists for this user and job");
        }

        JobRequest req = JobRequest.builder()
            .job(job)
            .business(job.getBusiness())
            .requestedUserId(targetUserId)
            .requestedUserType(UserType.valueOf(targetUserType.toUpperCase()))
            .status(RequestStatus.PENDING)
            .build();
        req = jobRequestRepository.save(req);

        notificationService.sendNotification(
            targetUserId, targetUserType,
            "job_request_received", "Job request",
            businessDisplayName(businessId)
                + " has requested you for the \"" + jobTitleSafe(job)
                + "\" job. Tap to accept or decline.",
            "job_request", req.getId());
    }

    @Override
    @Transactional
    public void cancelJobRequest(UUID requestId, UUID businessId) {
        JobRequest req = jobRequestRepository.findById(requestId)
            .orElseThrow(() -> new NotFoundException("Job request not found"));
        if (req.getBusiness() == null || !req.getBusiness().getId().equals(businessId)) {
            throw new ForbiddenException("This request is not yours to cancel");
        }
        if (req.getStatus() != RequestStatus.PENDING) {
            throw new BadRequestException(
                "Only pending requests can be cancelled — this one is already "
                + req.getStatus().name().toLowerCase());
        }

        // Notify the worker their invite is gone BEFORE we delete the
        // row (the notification stores the request id as a payload ref).
        try {
            notificationService.sendNotification(
                req.getRequestedUserId(),
                req.getRequestedUserType().name().toLowerCase(),
                "job_request_cancelled", "Job request cancelled",
                businessDisplayName(businessId)
                    + " cancelled the invite they sent you for \""
                    + jobTitleSafe(req.getJob()) + "\".",
                "job_request", req.getId());
        } catch (Exception ignore) { /* don't block cancellation on notif */ }

        jobRequestRepository.delete(req);
    }

    @Override
    @Transactional
    public void respondToJobRequest(UUID requestId, UUID userId, String userType, boolean accept) {
        JobRequest req = jobRequestRepository.findById(requestId)
            .orElseThrow(() -> new NotFoundException("Job request not found"));
        if (!req.getRequestedUserId().equals(userId)) {
            throw new ForbiddenException("This request is not for you");
        }

        req.setRespondedAt(OffsetDateTime.now());
        UUID businessId = req.getBusiness().getId();

        if (accept) {
            req.setStatus(RequestStatus.ACCEPTED);
            jobRequestRepository.save(req);

            // Materialise the accepted request as an ACCEPTED JobApplication
            // so the business's job detail screen has an applicantId to use
            // when later calling "Mark as Completed" (the frontend reads
            // assignedUserId from acceptedApplication.applicantId). Without
            // this step, the business has no row to point at and the
            // completed flow stays broken.
            Job job = req.getJob();
            UUID studentId = req.getRequestedUserId();
            UserType studentType = req.getRequestedUserType();

            java.util.Optional<JobApplication> existing =
                jobApplicationRepository.findByJobIdAndApplicantId(job.getId(), studentId);
            if (existing.isPresent()) {
                JobApplication app = existing.get();
                app.setStatus(ApplicationStatus.ACCEPTED);
                app.setRespondedAt(OffsetDateTime.now());
                jobApplicationRepository.save(app);
            } else {
                JobApplication newApp = JobApplication.builder()
                    .job(job)
                    .applicantId(studentId)
                    .applicantType(studentType)
                    .status(ApplicationStatus.ACCEPTED)
                    .respondedAt(OffsetDateTime.now())
                    .build();
                jobApplicationRepository.save(newApp);
            }

            // Collect every OTHER application + pending request on the
            // same job — once this worker accepts, the role is filled
            // and the others are no longer relevant. Notify each, then
            // DELETE the rows (per product spec: applications and
            // requests are cleared when the job becomes in-progress).
            List<JobApplication> otherApplications = jobApplicationRepository
                .findAllByJobId(job.getId()).stream()
                .filter(a -> !a.getApplicantId().equals(studentId))
                .collect(Collectors.toList());

            List<JobRequest> otherPendingRequests = jobRequestRepository
                .findAllByJobIdAndStatus(job.getId(), RequestStatus.PENDING).stream()
                .filter(r -> !r.getId().equals(requestId))
                .collect(Collectors.toList());

            // Move the job to IN_PROGRESS so the business's "Mark as
            // Completed" button becomes visible. Stamp the assigned
            // user on the job entity so the UI can render "Assigned
            // to: …" without waiting for the COMPLETED transition.
            if (job.getStatus() == JobStatus.OPEN) {
                job.setStatus(JobStatus.IN_PROGRESS);
                job.setAssignedUserId(studentId);
                job.setAssignedUserType(studentType);
                jobRepository.save(job);
            }

            String workerDisplay = workerDisplayName(studentId, studentType);
            String jobTitle = jobTitleSafe(job);
            String bizDisplay = businessDisplayName(businessId);
            notificationService.sendNotification(
                businessId, "BUSINESS",
                "job_request_accepted", "Job request accepted",
                workerDisplay + " accepted your \"" + jobTitle
                    + "\" job request — they're now assigned to the job.",
                "job_request", requestId);

            // Notify BEFORE deleting (notifications keep a payload ref).
            for (JobApplication other : otherApplications) {
                notificationService.sendNotification(
                    other.getApplicantId(),
                    other.getApplicantType().name().toLowerCase(),
                    "job_application_rejected", "Application not selected",
                    bizDisplay + " filled the \"" + jobTitle
                        + "\" role with another worker — your application "
                        + "is no longer active.",
                    "job_application", other.getId());
            }
            for (JobRequest cancelledReq : otherPendingRequests) {
                notificationService.sendNotification(
                    cancelledReq.getRequestedUserId(),
                    cancelledReq.getRequestedUserType().name().toLowerCase(),
                    "job_request_cancelled", "Job request cancelled",
                    bizDisplay + " filled the \"" + jobTitle
                        + "\" role they invited you for. "
                        + "The invite is no longer active.",
                    "job_request", cancelledReq.getId());
            }

            // Now safe to clear the rows out.
            if (!otherApplications.isEmpty()) {
                jobApplicationRepository.deleteAll(otherApplications);
            }
            if (!otherPendingRequests.isEmpty()) {
                jobRequestRepository.deleteAll(otherPendingRequests);
            }
        } else {
            req.setStatus(RequestStatus.REJECTED);
            jobRequestRepository.save(req);
            notificationService.sendNotification(
                businessId, "BUSINESS",
                "job_request_rejected", "Job request declined",
                workerDisplayName(req.getRequestedUserId(), req.getRequestedUserType())
                    + " declined your \"" + jobTitleSafe(req.getJob())
                    + "\" job request.",
                "job_request", requestId);
        }
    }

    @Override
    @Transactional(readOnly = true)
    public List<JobApplicationResponse> getApplicationsForJob(UUID jobId, UUID businessId) {
        // @Transactional keeps the Hibernate session open while we map
        // each JobApplication to a DTO. Without it, the lazy
        // `application.job` proxy reads inside
        // JobApplicationResponse.fromEntity (entity.getJob().getId() /
        // .getStatus()) throw LazyInitializationException and the
        // endpoint 500s — the frontend then renders "View applicants
        // (0)" with an empty list, which is exactly the bug the user
        // reported.
        Job job = jobRepository.findById(jobId)
            .orElseThrow(() -> new NotFoundException("Job not found"));
        if (!job.getBusiness().getId().equals(businessId)) {
            throw new ForbiddenException("You do not own this job");
        }
        return jobApplicationRepository.findAllByJobId(jobId).stream()
            .map(this::toApplicationResponse)
            .collect(Collectors.toList());
    }

    @Override
    @Transactional(readOnly = true)
    public List<JobApplicationResponse> getMyApplications(UUID userId, String userType) {
        // JobApplication.applicantType is @Enumerated(STRING) UserType.
        // Hibernate 6 needs the actual enum, not a string.
        if (userType == null) return java.util.Collections.emptyList();
        com.skillbridge.model.UserType applicantType;
        try {
            applicantType = com.skillbridge.model.UserType.valueOf(userType.toUpperCase());
        } catch (IllegalArgumentException e) {
            return java.util.Collections.emptyList();
        }
        // Per-row try so one bad join doesn't 500 the whole list.
        List<JobApplicationResponse> out = new ArrayList<>();
        for (JobApplication a : jobApplicationRepository
                .findAllByApplicantIdAndApplicantType(userId, applicantType)) {
            try {
                out.add(toApplicationResponse(a));
            } catch (Exception ex) {
                log.warn("getMyApplications: skipping application {} — {}",
                    a != null ? a.getId() : "null", ex.toString());
            }
        }
        return out;
    }

    @Override
    @Transactional(readOnly = true)
    public List<JobResponse> getMyJobs(UUID businessId) {
        // Find every job posted by this business — newest first so
        // the freshly posted role lands at the top.
        List<Job> jobs = jobRepository.findAllByBusinessId(businessId);
        log.info("getMyJobs: businessId={} returned {} row(s) from DB",
            businessId, jobs.size());
        if (jobs.isEmpty()) {
            return java.util.Collections.emptyList();
        }

        // Sort newest first, null-safe.
        jobs.sort((a, b) -> {
            OffsetDateTime ac = a.getCreatedAt();
            OffsetDateTime bc = b.getCreatedAt();
            if (ac == null && bc == null) return 0;
            if (ac == null) return 1;
            if (bc == null) return -1;
            return bc.compareTo(ac);
        });

        // ── BATCH LOAD related data in a handful of queries instead of
        // running ~N×(skills + count + assignee) round-trips per page.
        // For 18 jobs at ~5 skills each that previously meant ~130
        // round-trips before this endpoint could respond — now it's
        // bounded by a constant (≤ 6 queries regardless of N).
        List<UUID> jobIds = jobs.stream().map(Job::getId).collect(Collectors.toList());

        // 1. All job_skill rows in ONE query.
        Map<UUID, List<JobSkill>> jobSkillsByJob;
        try {
            jobSkillsByJob = jobSkillRepository.findAllByIdJobIdIn(jobIds).stream()
                .collect(Collectors.groupingBy(js -> js.getId().getJobId()));
        } catch (Exception ex) {
            log.warn("getMyJobs: batch skill load failed — {}", ex.getMessage());
            jobSkillsByJob = java.util.Collections.emptyMap();
        }

        // 2. Every skill referenced by those rows in ONE more query.
        Set<Integer> skillIds = jobSkillsByJob.values().stream()
            .flatMap(List::stream)
            .map(js -> js.getId().getSkillId())
            .collect(Collectors.toSet());
        Map<Integer, Skill> skillsById = new HashMap<>();
        if (!skillIds.isEmpty()) {
            try {
                skillRepository.findAllById(skillIds).forEach(s -> skillsById.put(s.getId(), s));
            } catch (Exception ex) {
                log.warn("getMyJobs: batch skill rows fetch failed — {}", ex.getMessage());
            }
        }

        // 3. Applicant counts for every job in ONE query, grouped by job_id.
        Map<UUID, Long> applicantCountByJob = java.util.Collections.emptyMap();
        try {
            applicantCountByJob = jobApplicationRepository.findAllByJobIdIn(jobIds).stream()
                .collect(Collectors.groupingBy(
                    a -> a.getJob().getId(),
                    Collectors.counting()));
        } catch (Exception ex) {
            log.warn("getMyJobs: batch applicant count failed — {}", ex.getMessage());
        }

        // 4. Assigned-worker names — group the assigned user ids by type
        //    and fire one findAllById per type so we don't paginate the
        //    student / other_user tables per job.
        Set<UUID> assignedStudentIds = new HashSet<>();
        Set<UUID> assignedOtherIds = new HashSet<>();
        for (Job j : jobs) {
            if (j.getAssignedUserId() == null || j.getAssignedUserType() == null) continue;
            if (j.getAssignedUserType() == UserType.STUDENT) assignedStudentIds.add(j.getAssignedUserId());
            else if (j.getAssignedUserType() == UserType.OTHER_USER) assignedOtherIds.add(j.getAssignedUserId());
        }
        Map<UUID, com.skillbridge.model.Student> studentsById = new HashMap<>();
        if (!assignedStudentIds.isEmpty()) {
            try {
                studentRepository.findAllById(assignedStudentIds)
                    .forEach(s -> studentsById.put(s.getId(), s));
            } catch (Exception ex) {
                log.warn("getMyJobs: batch student fetch failed — {}", ex.getMessage());
            }
        }
        Map<UUID, com.skillbridge.model.OtherUser> othersById = new HashMap<>();
        if (!assignedOtherIds.isEmpty()) {
            try {
                otherUserRepository.findAllById(assignedOtherIds)
                    .forEach(u -> othersById.put(u.getId(), u));
            } catch (Exception ex) {
                log.warn("getMyJobs: batch other-user fetch failed — {}", ex.getMessage());
            }
        }

        // Build the response list from the pre-loaded maps. Each row is
        // independently try/caught so one bad job can't blank the page.
        List<JobResponse> out = new ArrayList<>(jobs.size());
        for (Job job : jobs) {
            try {
                List<JobSkill> skills = jobSkillsByJob.getOrDefault(job.getId(), List.of());
                List<SkillResponse> required = skills.stream()
                    .filter(js -> Boolean.TRUE.equals(js.getIsRequired()))
                    .map(js -> skillsById.get(js.getId().getSkillId()))
                    .filter(Objects::nonNull)
                    .map(SkillResponse::fromEntity)
                    .collect(Collectors.toList());
                List<SkillResponse> nice = skills.stream()
                    .filter(js -> !Boolean.TRUE.equals(js.getIsRequired()))
                    .map(js -> skillsById.get(js.getId().getSkillId()))
                    .filter(Objects::nonNull)
                    .map(SkillResponse::fromEntity)
                    .collect(Collectors.toList());

                String businessName = null;
                String businessLogo = null;
                try {
                    if (job.getBusiness() != null) {
                        businessName = job.getBusiness().getBusinessName();
                        businessLogo = job.getBusiness().getLogoUrl();
                    }
                } catch (Exception ignore) { /* lazy proxy */ }

                JobResponse r = JobResponse.fromEntity(job, businessName, businessLogo, required, nice);
                Long count = applicantCountByJob.get(job.getId());
                r.setApplicantCount(count != null ? count.intValue() : 0);

                if (job.getAssignedUserId() != null && job.getAssignedUserType() != null) {
                    if (job.getAssignedUserType() == UserType.STUDENT) {
                        var s = studentsById.get(job.getAssignedUserId());
                        if (s != null) {
                            r.setAssignedUserFirstName(s.getFirstName());
                            r.setAssignedUserLastName(s.getLastName());
                        }
                    } else if (job.getAssignedUserType() == UserType.OTHER_USER) {
                        var u = othersById.get(job.getAssignedUserId());
                        if (u != null) {
                            r.setAssignedUserFirstName(u.getFirstName());
                            r.setAssignedUserLastName(u.getLastName());
                        }
                    }
                }
                out.add(r);
            } catch (Exception ex) {
                log.error("getMyJobs: skipping job {} — {}", job.getId(), ex.toString());
            }
        }

        log.info("getMyJobs: businessId={} returning {} JobResponse(s) after mapping",
            businessId, out.size());
        return out;
    }

    @Override
    @Transactional(readOnly = true)
    public List<JobApplicationResponse> getApplicationsReceivedByBusiness(UUID businessId) {
        // findAllByJob_Business_IdOrderByAppliedAtDesc lets a business
        // see every application across every one of their jobs without
        // having to click job by job. Newest first so the freshly-
        // arrived applications land at the top.
        return jobApplicationRepository
            .findAllByJob_Business_IdOrderByAppliedAtDesc(businessId).stream()
            .map(this::toApplicationResponse)
            .collect(Collectors.toList());
    }

    @Override
    @Transactional(readOnly = true)
    public List<com.skillbridge.dto.response.JobRequestResponse> getMySentRequests(UUID businessId) {
        // Newest first so the freshly-sent request lands at the top of
        // the business's list. @Transactional keeps the Hibernate
        // session open so the lazy job + business proxies on each
        // JobRequest row can be initialised in toJobRequestResponse
        // (previously the endpoint 500'd with LazyInitializationException).
        // Each row is mapped in its own try/catch so one bad request
        // can't blow up the whole list.
        List<com.skillbridge.dto.response.JobRequestResponse> out = new ArrayList<>();
        for (JobRequest req : jobRequestRepository
                .findAllByBusinessIdOrderByRequestedAtDesc(businessId)) {
            try {
                out.add(toJobRequestResponse(req));
            } catch (Exception ex) {
                log.warn("getMySentRequests: skipping request {} — {}",
                    req != null ? req.getId() : "null", ex.toString());
            }
        }
        return out;
    }

    @Override
    @Transactional(readOnly = true)
    public List<com.skillbridge.dto.response.JobRequestResponse> getMyIncomingRequests(UUID userId, String userType) {
        if (userType == null) return java.util.Collections.emptyList();
        UserType resolved;
        try {
            resolved = UserType.valueOf(userType.toUpperCase());
        } catch (IllegalArgumentException e) {
            return java.util.Collections.emptyList();
        }
        // Only workers can receive requests — refuse to leak admin /
        // business identities through this endpoint even if the JWT
        // somehow belongs to one.
        if (resolved != UserType.STUDENT && resolved != UserType.OTHER_USER) {
            return java.util.Collections.emptyList();
        }
        List<com.skillbridge.dto.response.JobRequestResponse> out = new ArrayList<>();
        for (JobRequest req : jobRequestRepository
                .findAllByRequestedUserIdAndRequestedUserTypeOrderByRequestedAtDesc(userId, resolved)) {
            try {
                out.add(toJobRequestResponse(req));
            } catch (Exception ex) {
                log.warn("getMyIncomingRequests: skipping request {} — {}",
                    req != null ? req.getId() : "null", ex.toString());
            }
        }
        return out;
    }

    /** Null-or-empty-or-whitespace check for the override-vs-fallback logic. */
    private static boolean isBlank(String s) {
        return s == null || s.trim().isEmpty();
    }
}
