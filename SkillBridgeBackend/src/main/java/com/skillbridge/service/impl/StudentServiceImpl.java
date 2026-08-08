package com.skillbridge.service.impl;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import lombok.RequiredArgsConstructor;
import com.skillbridge.service.StudentService;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.repository.SkillRepository;
import com.skillbridge.repository.ReviewRepository;
import com.skillbridge.repository.UserSkillRepository;
import com.skillbridge.repository.ProfileVisibilityRepository;
import com.skillbridge.repository.AdminRepository;
import com.skillbridge.service.EmailService;
import com.skillbridge.service.NotificationService;
import com.skillbridge.service.PendingRegistrationService;
import com.skillbridge.service.SupabaseAdminService;
import com.skillbridge.service.AdminService;
import com.skillbridge.dto.request.ApproveStudentRequest;
import com.skillbridge.dto.request.CreateStudentRequest;
import com.skillbridge.dto.request.RenewAcademicRequest;
import com.skillbridge.dto.request.UpdateStudentRequest;
import com.skillbridge.dto.request.UpgradeToPaidRequest;
import com.skillbridge.dto.response.ReviewResponse;
import com.skillbridge.dto.response.SkillResponse;
import com.skillbridge.dto.response.StudentPublicResponse;
import com.skillbridge.dto.response.StudentResponse;
import com.skillbridge.dto.request.UpdateProfileVisibilityRequest;
import com.skillbridge.model.AuthProvider;
import com.skillbridge.model.DegreeLevel;
import com.skillbridge.model.Gender;
import com.skillbridge.model.PendingSignup;
import com.skillbridge.model.Student;
import com.skillbridge.repository.PendingSignupRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.skillbridge.model.ProfileVisibility;
import com.skillbridge.model.Review;
import com.skillbridge.model.UserSkill;
import com.skillbridge.model.Skill;
import com.skillbridge.model.ApprovalStatus;
import com.skillbridge.model.UserType;
import com.skillbridge.exception.NotFoundException;
import com.skillbridge.exception.ConflictException;
import com.skillbridge.exception.ForbiddenException;

import java.util.*;
import java.time.OffsetDateTime;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class StudentServiceImpl implements StudentService {
    private final StudentRepository studentRepository;
    private final SkillRepository skillRepository;
    private final ReviewRepository reviewRepository;
    private final UserSkillRepository userSkillRepository;
    private final ProfileVisibilityRepository profileVisibilityRepository;
    private final AdminRepository adminRepository;
    private final NotificationService notificationService;
    private final SupabaseAdminService supabaseAdminService;
    private final AdminService adminService;
    private final EmailService emailService;
    private final PendingRegistrationService pendingRegistrationService;
    private final PendingSignupRepository pendingSignupRepository;
    private final com.skillbridge.service.UserDeletionService userDeletionService;
    private static final ObjectMapper STUDENT_JSON = new ObjectMapper();

    @Override
    public StudentResponse createStudent(CreateStudentRequest request, UUID userId) {
        if (studentRepository.existsById(userId)) {
            throw new ConflictException("Student already exists");
        }
        Student student = Student.builder()
            .id(userId)
            .email(request.getEmail())
            .authProvider(AuthProvider.valueOf(request.getAuthProvider().toUpperCase()))
            .firstName(request.getFirstName())
            .lastName(request.getLastName())
            .phone(request.getPhone())
            .dateOfBirth(request.getDateOfBirth())
            .gender(request.getGender() != null ? Gender.valueOf(request.getGender().toUpperCase()) : null)
            .city(request.getCity())
            .country(request.getCountry())
            .address(request.getAddress() != null ? request.getAddress() : "")
            .postalCode(request.getPostalCode() != null ? request.getPostalCode() : "")
            .bio(request.getBio())
            .universityName(request.getUniversityName())
            .studentCardUrl(request.getStudentCardUrl())
            .fieldOfStudy(request.getFieldOfStudy())
            .degreeLevel(request.getDegreeLevel() != null ? DegreeLevel.valueOf(request.getDegreeLevel().toUpperCase()) : null)
            .enrollmentYear(request.getEnrollmentYear())
            .graduationYear(request.getGraduationYear())
            .cvUrl(request.getCvUrl())
            .approvalStatus(ApprovalStatus.PENDING)
            .isActive(true)
            .build();
        student = studentRepository.save(student);

        // Create profile visibility preferences (set by the user during signup)
        ProfileVisibility visibility = ProfileVisibility.builder()
            .userId(userId)
            .userType(UserType.STUDENT)
            .hiddenFromGuests(Boolean.TRUE.equals(request.getHiddenFromGuests()))
            .hiddenFromStudents(Boolean.TRUE.equals(request.getHiddenFromStudents()))
            .hiddenFromOtherUsers(Boolean.TRUE.equals(request.getHiddenFromOtherUsers()))
            .build();
        profileVisibilityRepository.save(visibility);

        // Send in-app notification to admins so they know to review the new student
        notificationService.sendToAllAdminsWithPermission("APPROVE_STUDENTS", "new_student_signup", "New student signup",
            "A new student has signed up: " + request.getFirstName() + " " + request.getLastName() + " — " + request.getUniversityName());

        // Send welcome email to the student
        emailService.sendWelcome(request.getEmail(), request.getFirstName(), "student");

        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(userId, UserType.STUDENT);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(userId, UserType.STUDENT);
        return StudentResponse.fromEntity(student, averageStars, reviewCount);
    }

    @Override
    public StudentResponse getMyProfile(UUID userId) {
        Student student = studentRepository.findById(userId).orElseThrow(() -> new NotFoundException("Student not found"));
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(userId, UserType.STUDENT);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(userId, UserType.STUDENT);
        StudentResponse resp = StudentResponse.fromEntity(student, averageStars, reviewCount);
        // Sign the Supabase Storage URLs so the student's own profile
        // page can render the student card as an actual image (and the
        // CV as an actual PDF) instead of a Supabase error JSON. Same
        // rationale as pendingStudentSummary in the admin path —
        // public-bucket access depends on settings we can't always
        // control, signed URLs work either way.
        signResponseUrls(resp);
        return resp;
    }

    /**
     * Replace the Supabase Storage public URLs on a StudentResponse with
     * 24 h signed URLs in place. Safe to call with null fields; the
     * helper is a no-op when the URL isn't a Supabase Storage public URL
     * (e.g. an external Google avatar that's already directly
     * accessible).
     */
    private void signResponseUrls(StudentResponse r) {
        if (r == null) return;
        if (r.getStudentCardUrl() != null && !r.getStudentCardUrl().isBlank()) {
            r.setStudentCardUrl(supabaseAdminService.getSignedUrl(r.getStudentCardUrl(), 86400));
        }
        if (r.getAvatarUrl() != null && !r.getAvatarUrl().isBlank()) {
            r.setAvatarUrl(supabaseAdminService.getSignedUrl(r.getAvatarUrl(), 86400));
        }
        if (r.getCvUrl() != null && !r.getCvUrl().isBlank()) {
            r.setCvUrl(supabaseAdminService.getSignedUrl(r.getCvUrl(), 86400));
        }
    }

    @Override
    public StudentResponse updateMyProfile(UUID userId, UpdateStudentRequest request) {
        Student student = studentRepository.findById(userId).orElseThrow(() -> new NotFoundException("Student not found"));
        if (request.getFirstName() != null) student.setFirstName(request.getFirstName());
        if (request.getLastName() != null) student.setLastName(request.getLastName());
        if (request.getPhone() != null) student.setPhone(request.getPhone());
        if (request.getAvatarUrl() != null) student.setAvatarUrl(request.getAvatarUrl());
        if (request.getDateOfBirth() != null) student.setDateOfBirth(request.getDateOfBirth());
        if (request.getGender() != null) student.setGender(Gender.valueOf(request.getGender().toUpperCase()));
        if (request.getCity() != null) student.setCity(request.getCity());
        if (request.getCountry() != null) student.setCountry(request.getCountry());
        if (request.getAddress() != null) student.setAddress(request.getAddress());
        if (request.getBio() != null) student.setBio(request.getBio());
        if (request.getUniversityName() != null) student.setUniversityName(request.getUniversityName());
        if (request.getFieldOfStudy() != null) student.setFieldOfStudy(request.getFieldOfStudy());
        if (request.getDegreeLevel() != null) student.setDegreeLevel(DegreeLevel.valueOf(request.getDegreeLevel().toUpperCase()));
        if (request.getEnrollmentYear() != null) student.setEnrollmentYear(request.getEnrollmentYear());
        if (request.getGraduationYear() != null) student.setGraduationYear(request.getGraduationYear());
        if (request.getCvUrl() != null) student.setCvUrl(request.getCvUrl());
        // studentCardUrl is patchable so the post-signin handoff can
        // upload the photo to Supabase Storage and push the resulting
        // URL back here — without this line the URL stayed null and
        // admins couldn't see the card they needed to approve.
        if (request.getStudentCardUrl() != null) student.setStudentCardUrl(request.getStudentCardUrl());
        student = studentRepository.save(student);
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(userId, UserType.STUDENT);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(userId, UserType.STUDENT);
        StudentResponse resp = StudentResponse.fromEntity(student, averageStars, reviewCount);
        signResponseUrls(resp);
        return resp;
    }

    @Override
    @Transactional(readOnly = true)
    public StudentPublicResponse getPublicProfile(UUID profileId, UUID requesterId, String requesterType) {
        // Keep the Hibernate session open across the mapping step below —
        // ReviewResponse.fromEntity touches Review.job (LAZY) and would
        // otherwise throw LazyInitializationException under
        // spring.jpa.open-in-view=false (application.properties).
        Student student = studentRepository.findById(profileId).orElseThrow(() -> new NotFoundException("Student not found"));
        if (!"business".equals(requesterType)) {
            Optional<ProfileVisibility> visibility = profileVisibilityRepository.findByUserIdAndUserType(profileId, com.skillbridge.model.UserType.STUDENT);
            if (visibility.isPresent()) {
                ProfileVisibility v = visibility.get();
                if (requesterType == null && Boolean.TRUE.equals(v.getHiddenFromGuests())) {
                    throw new ForbiddenException("Profile is hidden from guests");
                }
                if ("student".equals(requesterType) && Boolean.TRUE.equals(v.getHiddenFromStudents())) {
                    throw new ForbiddenException("Profile is hidden from students");
                }
                if ("other_user".equals(requesterType) && Boolean.TRUE.equals(v.getHiddenFromOtherUsers())) {
                    throw new ForbiddenException("Profile is hidden from other users");
                }
            }
        }
        List<UserSkill> userSkills = userSkillRepository.findAllByUserIdAndUserType(profileId, UserType.STUDENT);
        List<SkillResponse> skills = userSkills.stream()
            .map(us -> skillRepository.findById(us.getId().getSkillId()).map(SkillResponse::fromEntity).orElse(null))
            .filter(java.util.Objects::nonNull)
            .collect(Collectors.toList());
        List<Review> reviews = reviewRepository.findAllByRevieweeIdAndRevieweeType(profileId, UserType.STUDENT);
        List<ReviewResponse> reviewResponses = reviews.stream()
            .map(r -> ReviewResponse.fromEntity(r, null, null, null)) // need to fetch names, but for now null
            .collect(Collectors.toList());
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(profileId, UserType.STUDENT);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(profileId, UserType.STUDENT);
        return StudentPublicResponse.fromEntity(student, skills, reviewResponses, averageStars, reviewCount);
    }

    @Override
    public void deleteAccount(UUID userId) {
        if (!studentRepository.existsById(userId)) {
            throw new NotFoundException("Student not found");
        }
        // Delegate the full cascade (DB side-tables + Supabase auth.users)
        // to UserDeletionService so every entry point uses the same logic.
        userDeletionService.deleteUser(userId, com.skillbridge.model.UserType.STUDENT);
    }

    @Override
    public List<StudentResponse> listAll(String approvalStatus, String city) {
        List<Student> students;
        if (approvalStatus != null) {
            // ApprovalStatus is an @Enumerated(STRING) enum — Hibernate 6
            // requires the enum value, not a string, in the JPQL parameter.
            try {
                ApprovalStatus statusEnum = ApprovalStatus.valueOf(approvalStatus.toUpperCase());
                students = studentRepository.findAllByApprovalStatus(statusEnum);
            } catch (IllegalArgumentException e) {
                students = java.util.Collections.emptyList();
            }
        } else {
            students = studentRepository.findAll();
        }
        if (city != null) {
            students = students.stream().filter(s -> city.equals(s.getCity())).collect(Collectors.toList());
        }
        return students.stream()
            .map(s -> {
                Double avg = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(s.getId(), UserType.STUDENT);
                Integer count = reviewRepository.countByRevieweeIdAndRevieweeType(s.getId(), UserType.STUDENT);
                return StudentResponse.fromEntity(s, avg, count);
            })
            .collect(Collectors.toList());
    }

    @Override
    @Transactional
    public StudentResponse approveStudent(UUID studentId, UUID adminId, ApproveStudentRequest request) {
        adminService.requirePermission(adminId, "APPROVE_STUDENTS");
        // Materialise the row from auth.users.user_metadata if needed. After
        // /api/auth/finalize, the student row is intentionally NOT created
        // until an admin approves — we create it here so the approval flow
        // can update it normally.
        Student student = studentRepository.findById(studentId)
            .orElseGet(() -> pendingRegistrationService.materialiseStudent(studentId));
        student.setApprovalStatus(ApprovalStatus.APPROVED);
        student.setApprovedBy(adminId);
        student.setApprovedAt(OffsetDateTime.now());
        student.setAccountExpiresAt(request.getAccountExpiresAt());
        // Re-activate the row on every approval — covers both the
        // first-time approval (already active) AND the renewal case
        // where SubscriptionExpiryScheduler.deactivateExpiredStudents
        // had flipped isActive to false when the previous year ended.
        // Without this the student would stay locked out even after
        // the admin approved their renewal.
        student.setIsActive(true);
        student = studentRepository.save(student);
        notificationService.sendNotification(studentId, "student", "account_approved", "Your account has been approved", "Welcome to SkillBridge! You can now log in and start using the platform.", null, null);
        // Send approval email
        emailService.sendAccountApproved(student.getEmail(), student.getFirstName());
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(studentId, UserType.STUDENT);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(studentId, UserType.STUDENT);
        return StudentResponse.fromEntity(student, averageStars, reviewCount);
    }

    @Override
    @Transactional
    public void rejectStudent(UUID studentId, UUID adminId, String rejectionReason) {
        adminService.requirePermission(adminId, "APPROVE_STUDENTS");
        // Pull the row if it exists; otherwise read pending data from auth.users
        // metadata so we can still send a rejection email and delete the auth user.
        Optional<Student> existing = studentRepository.findById(studentId);
        String email;
        String firstName;
        if (existing.isPresent()) {
            Student student = existing.get();
            email = student.getEmail();
            firstName = student.getFirstName();
            // Mark rejected so the audit trail captures who/when, then run
            // the full cascade through UserDeletionService (will also remove
            // the auth.users entry).
            student.setApprovalStatus(ApprovalStatus.REJECTED);
            student.setApprovedBy(adminId);
            student.setApprovedAt(OffsetDateTime.now());
            studentRepository.save(student);
        } else {
            // Pending student that never had a DB row — read email + first name
            // from the registration metadata so we can still notify them.
            Map<String, Object> meta = supabaseAdminService.getUserMetadata(studentId);
            Object reg = meta.get("registration");
            email = supabaseAdminService.getUserEmail(studentId);
            firstName = "";
            if (reg instanceof Map) {
                Map<?, ?> regMap = (Map<?, ?>) reg;
                if (firstName.isEmpty() && regMap.get("firstName") != null) {
                    firstName = String.valueOf(regMap.get("firstName"));
                }
                if (email == null && regMap.get("email") != null) {
                    email = String.valueOf(regMap.get("email"));
                }
            }
        }
        if (email != null) {
            emailService.sendAccountRejected(email, firstName, rejectionReason);
        }
        // Full cascade: side-tables, profile row, pending_signups, auth user.
        try {
            userDeletionService.deleteUser(studentId, com.skillbridge.model.UserType.STUDENT);
        } catch (Exception e) {
            // The student may have had no profile row (rejected before
            // approval) — fall back to deleting only the auth user.
            supabaseAdminService.deleteAuthUser(studentId);
        }
    }

    @Override
    public void updateProfileVisibility(UUID userId, UpdateProfileVisibilityRequest request) {
        ProfileVisibility visibility = profileVisibilityRepository.findByUserIdAndUserType(userId, UserType.STUDENT)
            .orElse(ProfileVisibility.builder().userId(userId).userType(UserType.STUDENT).build());
        if (request.getHiddenFromGuests() != null) visibility.setHiddenFromGuests(request.getHiddenFromGuests());
        if (request.getHiddenFromStudents() != null) visibility.setHiddenFromStudents(request.getHiddenFromStudents());
        if (request.getHiddenFromOtherUsers() != null) visibility.setHiddenFromOtherUsers(request.getHiddenFromOtherUsers());
        profileVisibilityRepository.save(visibility);
    }

    @Override
    public Map<String, Boolean> getProfileVisibility(UUID userId) {
        ProfileVisibility v = profileVisibilityRepository
            .findByUserIdAndUserType(userId, UserType.STUDENT)
            .orElse(null);
        Map<String, Boolean> out = new HashMap<>();
        out.put("hiddenFromGuests", v != null && Boolean.TRUE.equals(v.getHiddenFromGuests()));
        out.put("hiddenFromStudents", v != null && Boolean.TRUE.equals(v.getHiddenFromStudents()));
        out.put("hiddenFromOtherUsers", v != null && Boolean.TRUE.equals(v.getHiddenFromOtherUsers()));
        return out;
    }

    @Override
    public List<StudentPublicResponse> listPublic(String search, UUID requesterId, String requesterType) {
        // Only approved + active students appear in public listings.
        List<Student> students = studentRepository.findAll().stream()
            .filter(s -> s.getApprovalStatus() == ApprovalStatus.APPROVED)
            .filter(s -> Boolean.TRUE.equals(s.getIsActive()))
            .collect(Collectors.toList());

        // Optional name search (matches first name + last name + city).
        if (search != null && !search.isBlank()) {
            String q = search.toLowerCase().trim();
            students = students.stream()
                .filter(s ->
                    (s.getFirstName() != null && s.getFirstName().toLowerCase().contains(q))
                 || (s.getLastName() != null && s.getLastName().toLowerCase().contains(q))
                 || (s.getCity() != null && s.getCity().toLowerCase().contains(q))
                 || (s.getUniversityName() != null && s.getUniversityName().toLowerCase().contains(q)))
                .collect(Collectors.toList());
        }

        // Privacy filter: drop anyone hidden from this requester's role.
        // Businesses always see everyone. requesterType == null means guest.
        if (!"business".equals(requesterType)) {
            students = students.stream().filter(s -> {
                ProfileVisibility v = profileVisibilityRepository
                    .findByUserIdAndUserType(s.getId(), UserType.STUDENT)
                    .orElse(null);
                if (v == null) return true;
                if (requesterType == null && Boolean.TRUE.equals(v.getHiddenFromGuests())) return false;
                if ("student".equals(requesterType) && Boolean.TRUE.equals(v.getHiddenFromStudents())) return false;
                if ("other_user".equals(requesterType) && Boolean.TRUE.equals(v.getHiddenFromOtherUsers())) return false;
                return true;
            }).collect(Collectors.toList());
        }

        // Build the lightweight public response (no skills/reviews — these are
        // shown on the per-profile page when the user clicks through).
        // Batched review aggregate — same fix as BusinessServiceImpl
        // .listPublic. One DB round-trip for the whole page instead of
        // 2×N per-row queries. See ReviewRepository.aggregateByRevieweeIds.
        java.util.Map<UUID, double[]> agg = new java.util.HashMap<>();
        if (!students.isEmpty()) {
            try {
                java.util.List<UUID> ids = students.stream()
                    .map(Student::getId)
                    .collect(Collectors.toList());
                for (Object[] row : reviewRepository.aggregateByRevieweeIds(UserType.STUDENT, ids)) {
                    UUID id = (UUID) row[0];
                    Double avg = row[1] == null ? null : ((Number) row[1]).doubleValue();
                    Long count = row[2] == null ? 0L : ((Number) row[2]).longValue();
                    agg.put(id, new double[] { avg == null ? Double.NaN : avg, count.doubleValue() });
                }
            } catch (Exception e) {
                // Serve the listing without ratings rather than 500-ing
                // the whole page if the aggregate query has any runtime
                // issue. See matching block in BusinessServiceImpl.
                System.err.println("[student listPublic] review aggregate failed: " + e.getMessage());
            }
        }
        return students.stream().map(s -> {
            double[] pair = agg.get(s.getId());
            Double avg = (pair == null || Double.isNaN(pair[0])) ? null : pair[0];
            Integer count = pair == null ? 0 : (int) pair[1];
            return StudentPublicResponse.fromEntity(s,
                java.util.Collections.emptyList(),
                java.util.Collections.emptyList(),
                avg, count);
        }).collect(Collectors.toList());
    }

    @Override
    public StudentResponse renewAcademicStatus(UUID userId, RenewAcademicRequest request) {
        Student student = studentRepository.findById(userId)
            .orElseThrow(() -> new NotFoundException("Student not found"));
        if (request.getDegreeLevel() != null) student.setDegreeLevel(request.getDegreeLevel());
        if (request.getUniversityName() != null) student.setUniversityName(request.getUniversityName());
        if (request.getEmail() != null) student.setEmail(request.getEmail());
        student.setStudentCardUrl(request.getStudentCardUrl());
        // Submitting a renewal goes back into PENDING review — the account
        // stays locked (isExpired = true on the response, because
        // accountExpiresAt is unchanged and still in the past) until an
        // admin actually approves the new student card and sets a fresh
        // accountExpiresAt. Intentionally NOT flipping isActive to true
        // here: if the previous year's scheduler had deactivated the
        // account, it should stay deactivated until admin approval so the
        // user can't bypass the lock by simply re-submitting.
        student.setApprovalStatus(ApprovalStatus.PENDING);
        student = studentRepository.save(student);
        notificationService.sendToAllAdminsWithPermission(
            "APPROVE_STUDENTS", "new_student_signup",
            "Student academic renewal",
            "A student has submitted a new student card for academic status renewal.");
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(userId, UserType.STUDENT);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(userId, UserType.STUDENT);
        StudentResponse resp = StudentResponse.fromEntity(student, averageStars, reviewCount);
        signResponseUrls(resp);
        return resp;
    }

    @Override
    public Map<String, String> upgradeToPaid(UUID userId, UpgradeToPaidRequest request) {
        studentRepository.findById(userId)
            .orElseThrow(() -> new NotFoundException("Student not found"));
        return Map.of(
            "message", "Please proceed to payment to upgrade your account",
            "requiredUserType", request.getUserType()
        );
    }

    // ── Pay-first flow: pending student signups ─────────────────────────────

    @Override
    public List<Map<String, Object>> listPendingStudents(UUID adminId) {
        adminService.requirePermission(adminId, "APPROVE_STUDENTS");

        // Two sources are folded together:
        //
        // 1) NEW signups: rows in pending_signups for STUDENT users who
        //    confirmed their email. They have no auth.users row yet and no
        //    students row.
        //
        // 2) RENEWALS: existing students whose approvalStatus is PENDING.
        //    This happens when an existing student's accountExpiresAt has
        //    passed and they re-submitted their student card via
        //    PUT /api/students/me/renew-academic — that endpoint resets
        //    approvalStatus to PENDING and notifies admins.
        //
        // The admin sees one combined list, each row tagged with `kind`
        // so the UI can label them ("New" vs "Renewal") and so the
        // approve / reject endpoints know which flow to run.
        List<Map<String, Object>> out = new java.util.ArrayList<>();

        for (PendingSignup ps : pendingSignupRepository.findAll()) {
            if (ps.getUserType() != UserType.STUDENT) continue;
            if (!Boolean.TRUE.equals(ps.getEmailConfirmed())) continue;
            Map<String, Object> row = pendingStudentSummary(ps);
            row.put("kind", "NEW");
            out.add(row);
        }

        // Renewal requests — existing students with approvalStatus = PENDING.
        for (Student s : studentRepository.findAllByApprovalStatus(ApprovalStatus.PENDING)) {
            Map<String, Object> row = renewalStudentSummary(s);
            row.put("kind", "RENEWAL");
            out.add(row);
        }

        return out;
    }

    /**
     * Build the same flat shape as pendingStudentSummary but pulled from a
     * real Student row (renewal request). Critical fields:
     *   • studentId  → used by approve/reject so it knows to update the
     *                  existing students row rather than create a new one
     *   • kind=RENEWAL is set by the caller
     */
    private Map<String, Object> renewalStudentSummary(Student s) {
        Map<String, Object> out = new LinkedHashMap<>();
        // Reuse the same key shape the UI already consumes so the admin
        // page doesn't need to special-case renewals when rendering.
        out.put("pendingSignupId", null);
        out.put("studentId", s.getId());
        out.put("email", s.getEmail());
        out.put("firstName", s.getFirstName());
        out.put("lastName", s.getLastName());
        out.put("dateOfBirth", s.getDateOfBirth());
        out.put("gender", s.getGender() != null ? s.getGender().name() : null);
        out.put("phone", s.getPhone());
        out.put("country", s.getCountry());
        out.put("city", s.getCity());
        out.put("address", s.getAddress());
        out.put("postalCode", s.getPostalCode());
        out.put("universityName", s.getUniversityName());
        out.put("fieldOfStudy", s.getFieldOfStudy());
        out.put("degreeLevel", s.getDegreeLevel() != null ? s.getDegreeLevel().name() : null);
        out.put("enrollmentYear", s.getEnrollmentYear());
        out.put("graduationYear", s.getGraduationYear());
        out.put("bio", s.getBio());
        // Sign the URLs so the admin's MediaViewer renders the actual
        // image / PDF (instead of a Supabase error JSON when the bucket
        // is private). hasStudentCard / hasAvatar / hasCv stay computed
        // from the RAW URL so the muted "Not provided" DocTile doesn't
        // depend on signing succeeding.
        out.put("studentCardUrl", signIfPresent(s.getStudentCardUrl()));
        out.put("avatarUrl", signIfPresent(s.getAvatarUrl()));
        out.put("cvUrl", signIfPresent(s.getCvUrl()));
        out.put("hasStudentCard", s.getStudentCardUrl() != null && !s.getStudentCardUrl().isBlank());
        out.put("hasAvatar", s.getAvatarUrl() != null && !s.getAvatarUrl().isBlank());
        out.put("hasCv", s.getCvUrl() != null && !s.getCvUrl().isBlank());
        out.put("accountExpiresAt", s.getAccountExpiresAt());
        out.put("createdAt", s.getCreatedAt());
        out.put("emailConfirmed", true);
        return out;
    }

    @Override
    @Transactional
    public Map<String, Object> approvePendingStudent(UUID pendingSignupId, UUID adminId,
                                                      ApproveStudentRequest request) {
        adminService.requirePermission(adminId, "APPROVE_STUDENTS");

        PendingSignup ps = pendingSignupRepository.findById(pendingSignupId)
            .orElseThrow(() -> new NotFoundException("Pending student signup not found"));
        if (ps.getUserType() != UserType.STUDENT) {
            throw new ConflictException("That pending signup is not a student.");
        }
        if (Boolean.FALSE.equals(ps.getEmailConfirmed())) {
            throw new ConflictException("Student has not confirmed their email yet.");
        }

        // 1) Create the Supabase auth.users entry with the saved password.
        //
        // We use the PLAIN email (no `+student@` aliasing) so the user can
        // sign in with the address they typed in the signup form. The
        // earlier "+student" alias was producing two auth.users rows — one
        // Google login at the plain email, one email login at the alias —
        // and the user couldn't sign in with their normal email because it
        // resolved to the Google row (which has no password set).
        //
        // If an auth.users row already exists at this email (because the
        // user previously signed in with Google, or finished a different
        // signup path) we just SET the password on that row instead of
        // trying to create a duplicate. Result: one auth.users row per
        // email, supporting both Google and password sign-in if both are
        // attached.
        String plainEmail = ps.getEmail();
        Map<String, Object> meta = new HashMap<>();
        meta.put("user_type", "student");
        UUID authUserId = supabaseAdminService.findAuthUserIdByEmail(plainEmail);
        if (authUserId == null) {
            authUserId = supabaseAdminService.createAuthUser(plainEmail, ps.getPassword(), meta);
        } else {
            supabaseAdminService.setAuthUserPassword(authUserId, ps.getPassword());
        }

        // 2) Build the students row from the saved registration JSON.
        Map<String, Object> reg = parseRegistration(ps.getRegistrationJson());
        Student student = Student.builder()
            .id(authUserId)
            .email(ps.getEmail())
            .authProvider(AuthProvider.EMAIL)
            .firstName(getStr(reg, "firstName", ""))
            .lastName(getStr(reg, "lastName", ""))
            .phone(getStr(reg, "phone", null))
            .dateOfBirth(getDate(reg, "dateOfBirth"))
            .gender(getGender(reg, "gender"))
            .city(getStr(reg, "city", ""))
            .country(getStr(reg, "country", ""))
            .address(getStr(reg, "address", ""))
            .postalCode(getStr(reg, "postalCode", ""))
            .bio(getStr(reg, "bio", null))
            .universityName(getStr(reg, "universityName", ""))
            .studentCardUrl(getStr(reg, "studentCardUrl", null))
            .avatarUrl(getStr(reg, "avatarUrl", null))
            .fieldOfStudy(getStr(reg, "fieldOfStudy", null))
            .degreeLevel(getDegree(reg, "degreeLevel"))
            .enrollmentYear(getShort(reg, "enrollmentYear"))
            .graduationYear(getShort(reg, "graduationYear"))
            .cvUrl(getStr(reg, "cvUrl", null))
            .approvalStatus(ApprovalStatus.APPROVED)
            .approvedBy(adminId)
            .approvedAt(OffsetDateTime.now())
            .accountExpiresAt(request != null ? request.getAccountExpiresAt() : null)
            .isActive(true)
            .build();
        student = studentRepository.save(student);

        // 3) Visibility prefs.
        com.skillbridge.model.ProfileVisibility v = com.skillbridge.model.ProfileVisibility.builder()
            .userId(authUserId)
            .userType(UserType.STUDENT)
            .hiddenFromGuests(getBool(reg, "hiddenFromGuests"))
            .hiddenFromStudents(getBool(reg, "hiddenFromStudents"))
            .hiddenFromOtherUsers(getBool(reg, "hiddenFromOtherUsers"))
            .build();
        profileVisibilityRepository.save(v);

        // 4) Notify + email + drop ALL pending rows for this email.
        emailService.sendAccountApproved(ps.getEmail(), student.getFirstName());
        try {
            notificationService.sendNotification(authUserId, "student",
                "account_approved", "Your account has been approved",
                "Welcome to SkillBridge! You can now sign in.", null, null);
        } catch (Exception ignore) {}
        // Drop EVERY pending signup for this email — not just the one
        // we just approved. Background: a user can sign up as STUDENT
        // and then later sign up again as OTHER_USER / BUSINESS with
        // the same email while the STUDENT row is still pending; the
        // signup form lets this happen because pending_signups is
        // (email, userType)-unique, not email-unique. Once one of
        // those applications is approved the user has a real account
        // in auth.users, so any other pending rows are stale duplicates
        // — leaving them in the table would let the user click a now-
        // orphaned confirmation email and try to materialize a
        // second role on the same email, which would either crash
        // (auth.users PK collision) or silently overwrite the
        // approved record. deleteAllByEmailIgnoreCase is a single
        // indexed JPQL DELETE so the cleanup is one round-trip.
        pendingSignupRepository.deleteAllByEmailIgnoreCase(ps.getEmail());

        Map<String, Object> result = new HashMap<>();
        result.put("ok", true);
        result.put("studentId", authUserId);
        result.put("email", ps.getEmail());
        return result;
    }

    @Override
    @Transactional
    public void rejectPendingStudent(UUID pendingSignupId, UUID adminId, String reason) {
        adminService.requirePermission(adminId, "APPROVE_STUDENTS");
        PendingSignup ps = pendingSignupRepository.findById(pendingSignupId)
            .orElseThrow(() -> new NotFoundException("Pending student signup not found"));
        if (ps.getUserType() != UserType.STUDENT) {
            throw new ConflictException("That pending signup is not a student.");
        }
        // Capture the email + first name BEFORE deleting the row so the
        // rejection email still has the data after the row is gone.
        Map<String, Object> reg = parseRegistration(ps.getRegistrationJson());
        String email = ps.getEmail();
        String firstName = getStr(reg, "firstName", "");

        // Delete first, then email. If the SMTP send throws the
        // pending row is already gone — same fail-safe order the
        // approve path uses (it deletes every pending row for the
        // email after creating the auth account). Otherwise a flaky
        // SMTP would leave the pending row visible to the admin and
        // they couldn't try again because the second click would
        // re-trigger the same SMTP failure.
        pendingSignupRepository.delete(ps);
        try {
            emailService.sendAccountRejected(email, firstName, reason);
        } catch (Exception emailEx) {
            // Log but don't throw — the rejection itself succeeded;
            // the admin should still see HTTP 204 No Content and not
            // a 500 just because Gmail rate-limited the bounce mail.
            org.slf4j.LoggerFactory.getLogger(StudentServiceImpl.class)
                .warn("Rejection email to {} failed (rejection still applied): {}",
                    email, emailEx.getMessage());
        }
    }

    // ── helpers used by the pending-student methods ─────────────────────────

    private Map<String, Object> pendingStudentSummary(PendingSignup ps) {
        Map<String, Object> reg = parseRegistration(ps.getRegistrationJson());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("pendingSignupId", ps.getId());
        out.put("email", ps.getEmail());

        // Identity
        out.put("firstName", reg.getOrDefault("firstName", ""));
        out.put("lastName", reg.getOrDefault("lastName", ""));
        out.put("dateOfBirth", reg.getOrDefault("dateOfBirth", null));
        out.put("gender", reg.getOrDefault("gender", null));
        out.put("phone", reg.getOrDefault("phone", null));
        out.put("callingCode", reg.getOrDefault("callingCode", null));

        // Address
        out.put("country", reg.getOrDefault("country", null));
        out.put("city", reg.getOrDefault("city", null));
        out.put("address", reg.getOrDefault("address", null));
        out.put("postalCode", reg.getOrDefault("postalCode", null));

        // Academic
        out.put("universityName", reg.getOrDefault("universityName", ""));
        out.put("fieldOfStudy", reg.getOrDefault("fieldOfStudy", null));
        out.put("degreeLevel", reg.getOrDefault("degreeLevel", null));
        out.put("enrollmentYear", reg.getOrDefault("enrollmentYear", null));
        out.put("graduationYear", reg.getOrDefault("graduationYear", null));

        // Bio + uploads. The raw values in registration_json are Supabase
        // Storage PUBLIC URLs (returned by uploadToBucket at signup
        // time). Public URLs only actually serve the image bytes if the
        // bucket is set to public — we've seen environments where the
        // service-role key can upload but can't flip the bucket's
        // public flag, which made the URL return a Supabase error JSON
        // ("the photo downloaded as a .json file"). We replace each URL
        // with a SIGNED URL before returning, so the admin frontend
        // always gets a token-authorised URL that bypasses bucket
        // privacy entirely. 24 h expiry is plenty for one review
        // session; if the admin comes back tomorrow they just refresh
        // the page and get a fresh signed URL. hasStudentCard /
        // hasAvatar / hasCv flags are computed from the RAW URL so the
        // muted "Not provided" pill on the admin DocTile doesn't depend
        // on signing succeeding.
        out.put("bio", reg.getOrDefault("bio", null));
        Object cardUrl = reg.getOrDefault("studentCardUrl", null);
        Object avatarUrl = reg.getOrDefault("avatarUrl", null);
        Object cvUrl = reg.getOrDefault("cvUrl", null);
        out.put("studentCardUrl", signIfPresent(cardUrl));
        out.put("avatarUrl", signIfPresent(avatarUrl));
        out.put("cvUrl", signIfPresent(cvUrl));
        out.put("hasStudentCard", cardUrl != null && !String.valueOf(cardUrl).isBlank());
        out.put("hasAvatar", avatarUrl != null && !String.valueOf(avatarUrl).isBlank());
        out.put("hasCv", cvUrl != null && !String.valueOf(cvUrl).isBlank());

        // Visibility prefs (so admin can see what privacy settings the student picked).
        out.put("hiddenFromGuests", reg.getOrDefault("hiddenFromGuests", false));
        out.put("hiddenFromStudents", reg.getOrDefault("hiddenFromStudents", false));
        out.put("hiddenFromOtherUsers", reg.getOrDefault("hiddenFromOtherUsers", false));

        out.put("createdAt", ps.getCreatedAt());
        out.put("emailConfirmed", ps.getEmailConfirmed());
        return out;
    }

    /**
     * Sign a Supabase Storage public URL so the admin frontend can load
     * it regardless of whether the bucket is public or private. Returns
     * the input unchanged when:
     *   • it isn't a string (e.g. null because the student hasn't
     *     uploaded that document yet);
     *   • it's blank;
     *   • the supabase admin service couldn't sign it (logged at warn
     *     inside getSignedUrl; the original public URL is returned so
     *     the admin still has a link, even if it might error in the
     *     browser).
     *
     * 24 h is comfortable for one review session and keeps the URLs out
     * of admin chat logs / screenshots for long enough to matter.
     */
    private Object signIfPresent(Object rawUrl) {
        if (!(rawUrl instanceof String s)) return rawUrl;
        if (s.isBlank()) return rawUrl;
        return supabaseAdminService.getSignedUrl(s, 86400);
    }

    private static String aliasForAuth(String email, String tag) {
        if (email == null) return null;
        int at = email.indexOf('@');
        if (at < 0) return email;
        if (email.substring(0, at).contains("+")) return email;
        return email.substring(0, at) + "+" + tag + email.substring(at);
    }

    private static Map<String, Object> parseRegistration(String json) {
        if (json == null || json.isBlank()) return new HashMap<>();
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> m = STUDENT_JSON.readValue(json, Map.class);
            return m == null ? new HashMap<>() : m;
        } catch (Exception e) {
            return new HashMap<>();
        }
    }

    private static String getStr(Map<String, Object> m, String key, String fallback) {
        Object v = m.get(key);
        if (v == null) return fallback;
        String s = String.valueOf(v);
        return s.isEmpty() ? fallback : s;
    }
    private static Boolean getBool(Map<String, Object> m, String key) {
        Object v = m.get(key);
        if (v == null) return false;
        if (v instanceof Boolean b) return b;
        return Boolean.parseBoolean(String.valueOf(v));
    }
    private static Short getShort(Map<String, Object> m, String key) {
        Object v = m.get(key);
        if (v == null) return null;
        try { return Short.valueOf(String.valueOf(v).split("\\.")[0]); }
        catch (NumberFormatException e) { return null; }
    }
    private static java.time.LocalDate getDate(Map<String, Object> m, String key) {
        Object v = m.get(key);
        if (v == null) return null;
        try { return java.time.LocalDate.parse(String.valueOf(v)); }
        catch (Exception e) { return null; }
    }
    private static Gender getGender(Map<String, Object> m, String key) {
        Object v = m.get(key);
        if (v == null) return null;
        try { return Gender.valueOf(String.valueOf(v).toUpperCase()); }
        catch (IllegalArgumentException e) { return null; }
    }
    private static DegreeLevel getDegree(Map<String, Object> m, String key) {
        Object v = m.get(key);
        if (v == null) return null;
        try { return DegreeLevel.valueOf(String.valueOf(v).toUpperCase()); }
        catch (IllegalArgumentException e) { return null; }
    }
}
