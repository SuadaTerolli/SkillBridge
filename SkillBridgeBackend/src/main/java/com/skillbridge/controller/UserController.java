package com.skillbridge.controller;

import com.skillbridge.component.UserTypeResolver;
import com.skillbridge.exception.ForbiddenException;
import com.skillbridge.model.Job;
import com.skillbridge.model.JobStatus;
import com.skillbridge.model.OtherUser;
import com.skillbridge.model.Student;
import com.skillbridge.model.UserSkill;
import com.skillbridge.model.UserType;
import com.skillbridge.repository.JobRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.ReviewRepository;
import com.skillbridge.repository.SkillRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.repository.UserSkillRepository;
import com.skillbridge.service.DocxExportService;
import com.skillbridge.service.PdfExportService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@RestController
@RequiredArgsConstructor
public class UserController {

    private final PdfExportService pdfExportService;
    private final DocxExportService docxExportService;
    private final UserTypeResolver userTypeResolver;

    // Repositories needed for the cross-role search/list endpoints below.
    // We do simple in-memory joins here rather than introducing a new
    // service layer, because the queries are short and shared only by
    // BusinessController-side flows.
    private final StudentRepository studentRepository;
    private final OtherUserRepository otherUserRepository;
    private final JobRepository jobRepository;
    private final ReviewRepository reviewRepository;
    private final UserSkillRepository userSkillRepository;
    private final SkillRepository skillRepository;

    /** Download the user's completed-job history as a PDF. */
    @GetMapping("/api/users/me/history/pdf")
    public ResponseEntity<byte[]> downloadMyJobHistoryPdf(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        byte[] pdf = pdfExportService.generateJobHistoryPdf(userId, userType);
        return ResponseEntity.ok()
            .header(HttpHeaders.CONTENT_TYPE, "application/pdf")
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"job-history.pdf\"")
            .body(pdf);
    }

    /**
     * Download the user's completed-job history as a Word document (.docx).
     * Same content as the PDF endpoint, just in editable Word format.
     */
    @GetMapping("/api/users/me/history/docx")
    public ResponseEntity<byte[]> downloadMyJobHistoryDocx(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        byte[] docx = docxExportService.generateJobHistoryDocx(userId, userType);
        return ResponseEntity.ok()
            .header(HttpHeaders.CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"job-history.docx\"")
            .body(docx);
    }

    // ─────────────────────────────────────────────────────────────────────
    //  CROSS-ROLE SEARCH ENDPOINTS — used by /app/business/search.tsx and
    //  /app/business/search/[id].tsx. These power the "find a worker" view.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * Search students + other_users together, with optional name / city /
     * skill filters. Returned items are flagged with `previouslyWorked=true`
     * if the calling business has at least one COMPLETED job assigned to that
     * user. Auth required (any user type can call, but is mainly used by
     * businesses).
     *
     * Response shape per item:
     * {
     *   id: UUID, userType: "STUDENT"|"OTHER_USER",
     *   firstName, lastName, avatarUrl, city,
     *   degreeLevel?, occupation?,
     *   averageStars, reviewCount,
     *   skills: [{id, name}],
     *   previouslyWorked: boolean
     * }
     */
    @GetMapping("/api/users/search")
    public ResponseEntity<List<Map<String, Object>>> searchUsers(
            @RequestParam(required = false) String name,
            @RequestParam(required = false) String city,
            @RequestParam(required = false) String skillIds,
            Authentication authentication) {

        UUID requesterId = (UUID) authentication.getPrincipal();

        // Parse filters
        final String nameQ = name == null ? "" : name.trim().toLowerCase();
        final String cityQ = city == null ? "" : city.trim().toLowerCase();
        final Set<Integer> requiredSkillIds = parseSkillIds(skillIds);

        Set<UUID> previouslyWorkedIds = previouslyWorkedUserIds(requesterId);

        List<Map<String, Object>> out = new ArrayList<>();

        // Students
        for (Student s : studentRepository.findAllByIsActiveTrue()) {
            if (!matchesNameCity(s.getFirstName(), s.getLastName(), s.getCity(), nameQ, cityQ)) continue;
            List<UserSkill> skills = userSkillRepository.findAllByUserIdAndUserType(s.getId(), UserType.STUDENT);
            if (!matchesSkills(skills, requiredSkillIds)) continue;
            out.add(buildPersonRow(
                s.getId(), UserType.STUDENT, s.getFirstName(), s.getLastName(),
                s.getAvatarUrl(), s.getCity(),
                s.getDegreeLevel() != null ? s.getDegreeLevel().name() : null,
                null,
                skills, previouslyWorkedIds.contains(s.getId())));
        }
        // Other users
        for (OtherUser u : otherUserRepository.findAll()) {
            if (Boolean.FALSE.equals(u.getIsActive())) continue;
            if (!matchesNameCity(u.getFirstName(), u.getLastName(), u.getCity(), nameQ, cityQ)) continue;
            List<UserSkill> skills = userSkillRepository.findAllByUserIdAndUserType(u.getId(), UserType.OTHER_USER);
            if (!matchesSkills(skills, requiredSkillIds)) continue;
            out.add(buildPersonRow(
                u.getId(), UserType.OTHER_USER, u.getFirstName(), u.getLastName(),
                u.getAvatarUrl(), u.getCity(),
                null,
                u.getOccupation(),
                skills, previouslyWorkedIds.contains(u.getId())));
        }

        // Sort: previouslyWorked first, then by name.
        out.sort((a, b) -> {
            boolean ap = Boolean.TRUE.equals(a.get("previouslyWorked"));
            boolean bp = Boolean.TRUE.equals(b.get("previouslyWorked"));
            if (ap != bp) return ap ? -1 : 1;
            String an = String.valueOf(a.getOrDefault("firstName", ""));
            String bn = String.valueOf(b.getOrDefault("firstName", ""));
            return an.compareToIgnoreCase(bn);
        });

        return ResponseEntity.ok(out);
    }

    /**
     * List the users (students + other_users) that the calling business has
     * previously hired and successfully completed at least one job with.
     * Same response shape as /api/users/search but without filters.
     */
    @GetMapping("/api/users/previously-worked")
    public ResponseEntity<List<Map<String, Object>>> previouslyWorkedWith(Authentication authentication) {
        UUID businessId = (UUID) authentication.getPrincipal();

        List<Map<String, Object>> out = new ArrayList<>();
        Set<UUID> seen = new HashSet<>();

        for (Job j : jobRepository.findCompletedByBusinessId(businessId, JobStatus.COMPLETED)) {
            UUID userId = j.getAssignedUserId();
            UserType type = j.getAssignedUserType();
            if (userId == null || type == null) continue;
            if (!seen.add(userId)) continue;

            if (type == UserType.STUDENT) {
                studentRepository.findById(userId).ifPresent(s -> {
                    List<UserSkill> skills = userSkillRepository.findAllByUserIdAndUserType(s.getId(), UserType.STUDENT);
                    out.add(buildPersonRow(
                        s.getId(), UserType.STUDENT, s.getFirstName(), s.getLastName(),
                        s.getAvatarUrl(), s.getCity(),
                        s.getDegreeLevel() != null ? s.getDegreeLevel().name() : null,
                        null,
                        skills, true));
                });
            } else if (type == UserType.OTHER_USER) {
                otherUserRepository.findById(userId).ifPresent(u -> {
                    List<UserSkill> skills = userSkillRepository.findAllByUserIdAndUserType(u.getId(), UserType.OTHER_USER);
                    out.add(buildPersonRow(
                        u.getId(), UserType.OTHER_USER, u.getFirstName(), u.getLastName(),
                        u.getAvatarUrl(), u.getCity(),
                        null,
                        u.getOccupation(),
                        skills, true));
                });
            }
        }

        return ResponseEntity.ok(out);
    }

    /**
     * Return the COMPLETED jobs that the calling business and the given user
     * worked on together. Used to decide whether to show the "Leave a
     * Review" button on a worker's public profile from the business panel.
     *
     * Path:  type = 'student' | 'other_user', id = the user's UUID.
     */
    @GetMapping("/api/users/{type}/{id}/completed-jobs")
    public ResponseEntity<List<Map<String, Object>>> completedJobsBetween(
            @PathVariable String type,
            @PathVariable UUID id,
            Authentication authentication) {
        UUID businessId = (UUID) authentication.getPrincipal();
        UserType userType;
        try {
            userType = UserType.valueOf(type.toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new ForbiddenException("Unknown user type: " + type);
        }

        List<Map<String, Object>> out = jobRepository
            .findCompletedByBusinessId(businessId, JobStatus.COMPLETED)
            .stream()
            .filter(j -> j.getAssignedUserType() == userType
                      && id.equals(j.getAssignedUserId()))
            .map(j -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", j.getId());
                m.put("title", j.getTitle());
                m.put("completedAt", j.getCompletedAt());
                return m;
            })
            .collect(Collectors.toList());

        return ResponseEntity.ok(out);
    }

    // ─── helpers ────────────────────────────────────────────────────────

    private Set<UUID> previouslyWorkedUserIds(UUID businessId) {
        Set<UUID> ids = new HashSet<>();
        for (Job j : jobRepository.findCompletedByBusinessId(businessId, JobStatus.COMPLETED)) {
            if (j.getAssignedUserId() != null) ids.add(j.getAssignedUserId());
        }
        return ids;
    }

    private static Set<Integer> parseSkillIds(String csv) {
        if (csv == null || csv.isBlank()) return Collections.emptySet();
        Set<Integer> result = new HashSet<>();
        for (String s : csv.split(",")) {
            try { result.add(Integer.valueOf(s.trim())); }
            catch (NumberFormatException ignore) { /* skip junk */ }
        }
        return result;
    }

    private static boolean matchesNameCity(String first, String last, String city,
                                           String nameQ, String cityQ) {
        if (!nameQ.isEmpty()) {
            String full = ((first == null ? "" : first) + " " + (last == null ? "" : last)).toLowerCase();
            if (!full.contains(nameQ)) return false;
        }
        if (!cityQ.isEmpty()) {
            if (city == null || !city.toLowerCase().contains(cityQ)) return false;
        }
        return true;
    }

    private static boolean matchesSkills(List<UserSkill> userSkills, Set<Integer> required) {
        if (required.isEmpty()) return true;
        Set<Integer> userSkillIds = userSkills.stream()
            .map(us -> us.getId().getSkillId())
            .collect(Collectors.toSet());
        return userSkillIds.containsAll(required);
    }

    private Map<String, Object> buildPersonRow(UUID id, UserType type,
                                                String firstName, String lastName,
                                                String avatarUrl, String city,
                                                String degreeLevel, String occupation,
                                                List<UserSkill> userSkills,
                                                boolean previouslyWorked) {
        // Skills: hydrate the names from the skills master table.
        List<Map<String, Object>> skills = new ArrayList<>();
        for (UserSkill us : userSkills) {
            skillRepository.findById(us.getId().getSkillId()).ifPresent(sk -> {
                Map<String, Object> sm = new HashMap<>();
                sm.put("id", sk.getId());
                sm.put("name", sk.getName());
                skills.add(sm);
            });
        }
        Double avg = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(id, type);
        Integer count = reviewRepository.countByRevieweeIdAndRevieweeType(id, type);

        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", id);
        row.put("userType", type.name());
        row.put("firstName", firstName);
        row.put("lastName", lastName);
        row.put("avatarUrl", avatarUrl);
        row.put("city", city);
        row.put("degreeLevel", degreeLevel);
        row.put("occupation", occupation);
        row.put("averageStars", avg);
        row.put("reviewCount", count == null ? 0 : count);
        row.put("skills", skills);
        row.put("previouslyWorked", previouslyWorked);
        return row;
    }
}
