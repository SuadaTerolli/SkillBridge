package com.skillbridge.service.impl;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import lombok.RequiredArgsConstructor;
import com.skillbridge.service.SkillService;
import com.skillbridge.repository.SkillRepository;
import com.skillbridge.repository.PendingSkillRepository;
import com.skillbridge.repository.UserSkillRepository;
import com.skillbridge.repository.JobSkillRepository;
import com.skillbridge.repository.AdminRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.repository.JobRepository;
import com.skillbridge.service.NotificationService;
import com.skillbridge.service.AdminService;
import com.skillbridge.dto.request.SubmitSkillRequest;
import com.skillbridge.dto.response.PendingSkillResponse;
import com.skillbridge.dto.response.SkillResponse;
import com.skillbridge.model.PendingSkill;
import com.skillbridge.model.Skill;
import com.skillbridge.model.UserSkill;
import com.skillbridge.model.UserSkillId;
import com.skillbridge.model.JobSkill;
import com.skillbridge.model.JobSkillId;
import com.skillbridge.model.Job;
import com.skillbridge.model.Admin;
import com.skillbridge.model.ApprovalStatus;
import com.skillbridge.model.UserType;
import com.skillbridge.exception.BadRequestException;
import com.skillbridge.exception.ConflictException;
import com.skillbridge.exception.NotFoundException;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import java.time.OffsetDateTime;

@Service
@RequiredArgsConstructor
public class SkillServiceImpl implements SkillService {
    private final SkillRepository skillRepository;
    private final PendingSkillRepository pendingSkillRepository;
    private final UserSkillRepository userSkillRepository;
    private final JobSkillRepository jobSkillRepository;
    private final AdminRepository adminRepository;
    private final StudentRepository studentRepository;
    private final OtherUserRepository otherUserRepository;
    private final BusinessRepository businessRepository;
    private final JobRepository jobRepository;
    private final NotificationService notificationService;
    private final AdminService adminService;

    private static final Pattern SKILL_NAME_PATTERN = Pattern.compile("^[a-zA-Z0-9\\s\\-]+$");

    @Override
    public List<SkillResponse> getAllSkills(String search) {
        List<Skill> skills;
        if (search == null || search.trim().isEmpty()) {
            skills = skillRepository.findAllByOrderByNameAsc();
        } else {
            skills = skillRepository.searchByName(search.trim());
        }
        return skills.stream().map(SkillResponse::fromEntity).toList();
    }

    @Override
    public PendingSkillResponse submitSkillForApproval(SubmitSkillRequest request, UUID submitterId, String submitterType) {
        String name = request.getSkillName().trim().toLowerCase();
        if (name.length() < 2 || !SKILL_NAME_PATTERN.matcher(name).matches()) {
            throw new BadRequestException("Skill name must be at least 2 characters and contain only letters, numbers, spaces, and hyphens");
        }
        if (skillRepository.findByNameIgnoreCase(name).isPresent()) {
            throw new ConflictException("Skill already exists");
        }
        if (pendingSkillRepository.findByNameIgnoreCaseAndStatus(name, ApprovalStatus.PENDING).isPresent()) {
            throw new ConflictException("Skill is already pending approval");
        }

        // targetJobId is optional — businesses suggesting a new skill while
        // EDITING an already-saved job pass the job id so the approval
        // handler can attach the freshly created Skill to job_skills with
        // is_required = false ("nice-to-have"). If the targetJobId belongs
        // to someone else (stale id, copy/paste from a different business)
        // or no longer exists, we silently drop it instead of throwing — the
        // skill submission itself is still valid, we just skip the
        // auto-attach step on approve.
        UUID targetJobId = request.getTargetJobId();
        if (targetJobId != null && submitterId != null) {
            var maybeJob = jobRepository.findById(targetJobId);
            boolean validTarget = maybeJob
                .map(j -> j.getBusiness() != null
                    && submitterId.equals(j.getBusiness().getId()))
                .orElse(false);
            if (!validTarget) {
                targetJobId = null;
            }
        }

        PendingSkill pending = PendingSkill.builder()
            .name(name)
            .submittedBy(submitterId)
            .submittedByType(submitterType == null ? null
                    : UserType.valueOf(submitterType.toUpperCase()))
            .status(ApprovalStatus.PENDING)
            .targetJobId(targetJobId)
            .build();
        pending = pendingSkillRepository.save(pending);

        // Send notification to admins with MANAGE_SKILLS — pass the enum,
        // not a String, so Hibernate 6 accepts the parameter.
        List<Admin> admins = adminRepository.findAllByPermissionsContaining(
            com.skillbridge.model.AdminPermission.MANAGE_SKILLS);
        for (Admin admin : admins) {
            notificationService.sendNotification(admin.getId(), "admin", "new_skill_submission",
                "New skill submitted", "New skill submitted for approval: " + name, "pending_skill", null);
        }
        return PendingSkillResponse.fromEntity(pending, resolveSubmitterName(pending));
    }

    @Override
    public SkillResponse addSkillToUser(UUID userId, String userType, Integer skillId) {
        Skill skill = skillRepository.findById(skillId).orElseThrow(() -> new NotFoundException("Skill not found"));
        if (userSkillRepository.existsByUserIdAndUserTypeAndSkillId(userId, UserType.valueOf(userType.toUpperCase()), skillId)) {
            throw new ConflictException("User already has this skill");
        }
        UserSkill userSkill = UserSkill.builder()
            .id(new UserSkillId(userId, skillId))
            .userType(UserType.valueOf(userType.toUpperCase()))
            .skill(skill)
            .build();
        userSkillRepository.save(userSkill);
        return SkillResponse.fromEntity(skill);
    }

    @Override
    public void removeSkillFromUser(UUID userId, String userType, Integer skillId) {
        if (!userSkillRepository.existsByUserIdAndUserTypeAndSkillId(userId, UserType.valueOf(userType.toUpperCase()), skillId)) {
            throw new NotFoundException("Skill not found for user");
        }
        userSkillRepository.deleteByUserIdAndUserTypeAndSkillId(userId, UserType.valueOf(userType.toUpperCase()), skillId);
    }

    @Override
    public List<SkillResponse> getUserSkills(UUID userId, String userType) {
        List<UserSkill> userSkills = userSkillRepository.findAllByUserIdAndUserType(userId, UserType.valueOf(userType.toUpperCase()));
        return userSkills.stream()
            .map(us -> skillRepository.findById(us.getId().getSkillId()).orElse(null))
            .filter(java.util.Objects::nonNull)
            .map(SkillResponse::fromEntity)
            .toList();
    }

    @Override
    public List<PendingSkillResponse> getMyPendingSkills(UUID userId) {
        if (userId == null) return List.of();
        List<PendingSkill> pendings = pendingSkillRepository
            .findBySubmittedByAndStatus(userId, ApprovalStatus.PENDING);
        return pendings.stream()
            .map(p -> PendingSkillResponse.fromEntity(p, resolveSubmitterName(p)))
            .toList();
    }

    @Override
    public List<PendingSkillResponse> listPendingSkills(UUID adminId) {
        adminService.requirePermission(adminId, "MANAGE_SKILLS");
        List<PendingSkill> pendings = pendingSkillRepository.findAllByStatus(ApprovalStatus.PENDING);
        return pendings.stream()
            .map(p -> PendingSkillResponse.fromEntity(p, resolveSubmitterName(p)))
            .toList();
    }

    @Override
    @Transactional
    public void approveSkill(UUID adminId, Integer pendingSkillId) {
        adminService.requirePermission(adminId, "MANAGE_SKILLS");
        PendingSkill pending = pendingSkillRepository.findById(pendingSkillId).orElseThrow(() -> new NotFoundException("Pending skill not found"));
        if (pending.getStatus() != ApprovalStatus.PENDING) {
            throw new ConflictException("Skill is not pending");
        }

        // 1) Make sure the master row exists. If a parallel admin already
        //    created it (race), just reuse the existing one.
        Skill skill = skillRepository.findByNameIgnoreCase(pending.getName())
            .orElseGet(() -> skillRepository.save(
                Skill.builder().name(pending.getName()).build()));

        // 2) Attach the freshly-approved skill to whoever requested it,
        //    so it shows up automatically in their account / job page
        //    as soon as the admin clicks Approve — no second click
        //    needed. The attachment shape depends on the submitter:
        //
        //      STUDENT / OTHER_USER  → user_skills row (their profile)
        //      BUSINESS + targetJobId → job_skills row with
        //                                is_required=false (nice-to-have)
        //
        //    All three branches are defensive: if the submitter has
        //    since been deleted, or the target job has since been
        //    deleted, we skip silently rather than 500-ing the admin
        //    out of a perfectly valid approval.
        UUID submitterId = pending.getSubmittedBy();
        UserType submitterType = pending.getSubmittedByType();
        if (submitterId != null && submitterType != null) {
            switch (submitterType) {
                case STUDENT -> attachSkillToUser(submitterId, UserType.STUDENT, skill);
                case OTHER_USER -> attachSkillToUser(submitterId, UserType.OTHER_USER, skill);
                case BUSINESS -> {
                    UUID targetJobId = pending.getTargetJobId();
                    if (targetJobId != null) {
                        attachSkillToJob(targetJobId, skill);
                    }
                    // No user_skills row for businesses — they don't
                    // carry personal skills on their account, only
                    // jobs do.
                }
                default -> { /* ADMIN / GUEST — nothing to attach. */ }
            }
        }

        // 3) Mark the pending row reviewed.
        pending.setStatus(ApprovalStatus.APPROVED);
        pending.setReviewedBy(adminId);
        pending.setReviewedAt(OffsetDateTime.now());
        pendingSkillRepository.save(pending);

        // 4) Notify the submitter (skip when submitter is unknown, e.g.
        //    admin-direct adds).
        if (submitterId != null && submitterType != null) {
            notificationService.sendNotification(
                submitterId,
                submitterType.name().toLowerCase(),
                "skill_approved",
                "Skill approved",
                "Your suggested skill \"" + pending.getName() + "\" was approved and added to your account.",
                "skill",
                null);
        }
    }

    @Override
    @Transactional
    public void rejectSkill(UUID adminId, Integer pendingSkillId) {
        adminService.requirePermission(adminId, "MANAGE_SKILLS");
        PendingSkill pending = pendingSkillRepository.findById(pendingSkillId).orElseThrow(() -> new NotFoundException("Pending skill not found"));
        if (pending.getStatus() != ApprovalStatus.PENDING) {
            throw new ConflictException("Skill is not pending");
        }

        pending.setStatus(ApprovalStatus.REJECTED);
        pending.setReviewedBy(adminId);
        pending.setReviewedAt(OffsetDateTime.now());
        pendingSkillRepository.save(pending);

        // The pending row leaving PENDING is enough to make it disappear
        // from the submitter's "Pending approval" chips (the user-facing
        // list endpoint filters by status = PENDING). The submitter
        // never had a user_skills / job_skills row for this skill in
        // the first place — those are only created on approve — so
        // there is nothing to delete from their account.

        // Notify the submitter so they actually know it was rejected,
        // instead of wondering why the chip silently vanished.
        UUID submitterId = pending.getSubmittedBy();
        UserType submitterType = pending.getSubmittedByType();
        if (submitterId != null && submitterType != null) {
            notificationService.sendNotification(
                submitterId,
                submitterType.name().toLowerCase(),
                "skill_rejected",
                "Skill rejected",
                "Your suggested skill \"" + pending.getName() + "\" was not approved by an admin.",
                "skill",
                null);
        }
    }

    @Override
    public void deleteApprovedSkill(UUID adminId, Integer skillId) {
        adminService.requirePermission(adminId, "MANAGE_SKILLS");
        skillRepository.deleteById(skillId);
    }

    // ── helpers ──────────────────────────────────────────────────────

    /**
     * Idempotent user_skills insert. Used by the approval handler so
     * approving twice (or approving a skill the user happens to have
     * already added directly) doesn't blow up with a unique-key
     * violation.
     */
    private void attachSkillToUser(UUID userId, UserType userType, Skill skill) {
        if (userSkillRepository.existsByUserIdAndUserTypeAndSkillId(
                userId, userType, skill.getId())) {
            return;
        }
        UserSkill userSkill = UserSkill.builder()
            .id(new UserSkillId(userId, skill.getId()))
            .userType(userType)
            .skill(skill)
            .build();
        userSkillRepository.save(userSkill);
    }

    /**
     * Idempotent job_skills insert with is_required = false. The
     * approved row is treated as "nice-to-have" because the business
     * suggested it after the job was already published — if it were
     * critical they'd have picked it from the master list. If they
     * decide they want it required, they edit the job and toggle the
     * chip.
     */
    private void attachSkillToJob(UUID jobId, Skill skill) {
        if (!jobRepository.existsById(jobId)) return;
        JobSkillId id = new JobSkillId(jobId, skill.getId());
        if (jobSkillRepository.existsById(id)) return;
        Job job = jobRepository.getReferenceById(jobId);
        JobSkill js = JobSkill.builder()
            .id(id)
            .job(job)
            .skill(skill)
            .isRequired(false)
            .build();
        jobSkillRepository.save(js);
    }

    /**
     * Resolve a human-readable name for the submitter. Used to render
     * the "Submitted by …" line on the admin review page (the frontend
     * already reads `submittedByName` from this DTO). Returns null when
     * we can't look it up — better empty than a confusing "Unknown".
     */
    private String resolveSubmitterName(PendingSkill p) {
        UUID id = p.getSubmittedBy();
        UserType t = p.getSubmittedByType();
        if (id == null || t == null) return null;
        try {
            return switch (t) {
                case STUDENT -> studentRepository.findById(id)
                    .map(s -> joinName(s.getFirstName(), s.getLastName()))
                    .orElse(null);
                case OTHER_USER -> otherUserRepository.findById(id)
                    .map(o -> joinName(o.getFirstName(), o.getLastName()))
                    .orElse(null);
                case BUSINESS -> businessRepository.findById(id)
                    .map(b -> b.getBusinessName())
                    .orElse(null);
                default -> null;
            };
        } catch (Exception e) {
            return null;
        }
    }

    private static String joinName(String first, String last) {
        String f = first == null ? "" : first.trim();
        String l = last == null ? "" : last.trim();
        String joined = (f + " " + l).trim();
        return joined.isEmpty() ? null : joined;
    }
}
