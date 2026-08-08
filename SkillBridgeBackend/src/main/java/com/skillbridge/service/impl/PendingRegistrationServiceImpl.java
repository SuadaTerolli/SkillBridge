package com.skillbridge.service.impl;

import com.skillbridge.exception.NotFoundException;
import com.skillbridge.model.ApprovalStatus;
import com.skillbridge.model.AuthProvider;
import com.skillbridge.model.Business;
import com.skillbridge.model.CompanySize;
import com.skillbridge.model.DegreeLevel;
import com.skillbridge.model.Gender;
import com.skillbridge.model.OtherUser;
import com.skillbridge.model.ProfileVisibility;
import com.skillbridge.model.Student;
import com.skillbridge.model.UserType;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.ProfileVisibilityRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.service.PendingRegistrationService;
import com.skillbridge.service.SupabaseAdminService;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * @see PendingRegistrationService
 */
@Service
@RequiredArgsConstructor
public class PendingRegistrationServiceImpl implements PendingRegistrationService {

    private static final Logger log = LoggerFactory.getLogger(PendingRegistrationServiceImpl.class);

    private final StudentRepository studentRepository;
    private final BusinessRepository businessRepository;
    private final OtherUserRepository otherUserRepository;
    private final ProfileVisibilityRepository profileVisibilityRepository;
    private final SupabaseAdminService supabaseAdminService;

    /**
     * Read auth.users.user_metadata.registration. Throws NotFoundException if
     * either the metadata or the registration sub-object is missing.
     */
    @SuppressWarnings("unchecked")
    private Map<String, Object> requireRegistration(UUID userId, String expectedUserType) {
        Map<String, Object> meta = supabaseAdminService.getUserMetadata(userId);
        Object userType = meta.get("user_type");
        Object registration = meta.get("registration");
        if (userType == null) {
            throw new NotFoundException("No pending registration found for user " + userId);
        }
        if (!String.valueOf(userType).equalsIgnoreCase(expectedUserType)) {
            throw new NotFoundException(
                "Pending registration is for " + userType + ", expected " + expectedUserType);
        }
        if (!(registration instanceof Map)) {
            throw new NotFoundException("Pending registration payload is missing for user " + userId);
        }
        return (Map<String, Object>) registration;
    }

    /**
     * After we materialise a row, drop the metadata keys so /api/auth/me will
     * fall through to the proper tables instead of treating the user as pending.
     */
    private void clearMetadata(UUID userId) {
        Map<String, Object> patch = new HashMap<>();
        patch.put("user_type", null);
        patch.put("registration", null);
        patch.put("finalized_at", null);
        try {
            supabaseAdminService.updateUserMetadata(userId, patch);
        } catch (Exception e) {
            // Non-fatal — having stale metadata after a successful materialisation
            // doesn't break anything because /api/auth/me checks the table first.
            log.warn("Failed to clear metadata for {}: {}", userId, e.getMessage());
        }
    }

    @Override
    public Student materialiseStudent(UUID userId) {
        // Idempotent — if a row already exists, just return it.
        if (studentRepository.existsById(userId)) {
            return studentRepository.findById(userId).get();
        }

        Map<String, Object> reg = requireRegistration(userId, "student");
        String email = pickEmail(userId, reg);

        Student student = Student.builder()
            .id(userId)
            .email(email)
            .authProvider(authProvider(reg))
            .firstName(str(reg.get("firstName"), ""))
            .lastName(str(reg.get("lastName"), ""))
            .phone(str(reg.get("phone"), null))
            .dateOfBirth(date(reg.get("dateOfBirth")))
            .gender(gender(reg.get("gender")))
            .city(str(reg.get("city"), ""))
            .country(str(reg.get("country"), ""))
            .address(str(reg.get("address"), ""))
            .postalCode(str(reg.get("postalCode"), ""))
            .bio(str(reg.get("bio"), null))
            .universityName(str(reg.get("universityName"), ""))
            .studentCardUrl(str(reg.get("studentCardUrl"), null))
            .avatarUrl(str(reg.get("avatarUrl"), null))
            .fieldOfStudy(str(reg.get("fieldOfStudy"), null))
            .degreeLevel(degree(reg.get("degreeLevel")))
            .enrollmentYear(shortVal(reg.get("enrollmentYear")))
            .graduationYear(shortVal(reg.get("graduationYear")))
            .cvUrl(str(reg.get("cvUrl"), null))
            .approvalStatus(ApprovalStatus.PENDING)
            .isActive(true)
            .build();
        student = studentRepository.save(student);

        // Profile visibility preferences — same as StudentServiceImpl.createStudent.
        ProfileVisibility visibility = ProfileVisibility.builder()
            .userId(userId)
            .userType(UserType.STUDENT)
            .hiddenFromGuests(bool(reg.get("hiddenFromGuests")))
            .hiddenFromStudents(bool(reg.get("hiddenFromStudents")))
            .hiddenFromOtherUsers(bool(reg.get("hiddenFromOtherUsers")))
            .build();
        profileVisibilityRepository.save(visibility);

        clearMetadata(userId);
        return student;
    }

    @Override
    public Business materialiseBusiness(UUID userId) {
        if (businessRepository.existsById(userId)) {
            return businessRepository.findById(userId).get();
        }

        Map<String, Object> reg = requireRegistration(userId, "business");
        String email = pickEmail(userId, reg);
        String contactEmail = str(reg.get("contactEmail"), email);

        Business business = Business.builder()
            .id(userId)
            .email(email)
            .authProvider(authProvider(reg))
            .businessName(str(reg.get("businessName"), ""))
            .contactPersonName(str(reg.get("contactPersonName"), null))
            .phone(str(reg.get("phone"), null))
            .logoUrl(str(reg.get("logoUrl"), null))
            .description(str(reg.get("description"), null))
            .industry(str(reg.get("industry"), null))
            .websiteUrl(str(reg.get("websiteUrl"), null))
            .contactEmail(contactEmail)
            .businessCity(str(reg.get("businessCity"), ""))
            .businessCountry(str(reg.get("businessCountry"), ""))
            .address(str(reg.get("businessAddress"), ""))
            .postalCode(str(reg.get("postalCode"), ""))
            .latitude(decimal(reg.get("latitude")))
            .longitude(decimal(reg.get("longitude")))
            .taxId(str(reg.get("taxId"), null))
            .companySize(companySize(reg.get("companySize")))
            .foundedYear(shortVal(reg.get("foundedYear")))
            .isActive(false) // PaymentService flips this to true after payment.
            .build();
        business = businessRepository.save(business);
        // Don't clear metadata yet — PaymentService does it after the row is active.
        return business;
    }

    @Override
    public OtherUser materialiseOtherUser(UUID userId) {
        if (otherUserRepository.existsById(userId)) {
            return otherUserRepository.findById(userId).get();
        }

        Map<String, Object> reg = requireRegistration(userId, "other_user");
        String email = pickEmail(userId, reg);

        OtherUser user = OtherUser.builder()
            .id(userId)
            .email(email)
            .authProvider(authProvider(reg))
            .firstName(str(reg.get("firstName"), ""))
            .lastName(str(reg.get("lastName"), ""))
            .phone(str(reg.get("phone"), null))
            .dateOfBirth(date(reg.get("dateOfBirth")))
            .gender(gender(reg.get("gender")))
            .city(str(reg.get("city"), ""))
            .country(str(reg.get("country"), ""))
            .address(str(reg.get("address"), ""))
            .postalCode(str(reg.get("postalCode"), ""))
            .bio(str(reg.get("bio"), null))
            .occupation(str(reg.get("occupation"), ""))
            .workExperienceYears(shortVal(reg.get("workExperienceYears")))
            .avatarUrl(str(reg.get("avatarUrl"), null))
            .cvUrl(str(reg.get("cvUrl"), null))
            .isActive(false)
            .build();
        user = otherUserRepository.save(user);

        ProfileVisibility visibility = ProfileVisibility.builder()
            .userId(userId)
            .userType(UserType.OTHER_USER)
            .hiddenFromGuests(bool(reg.get("hiddenFromGuests")))
            .hiddenFromStudents(bool(reg.get("hiddenFromStudents")))
            .hiddenFromOtherUsers(bool(reg.get("hiddenFromOtherUsers")))
            .build();
        profileVisibilityRepository.save(visibility);
        return user;
    }

    // ── conversion helpers ───────────────────────────────────────────────────

    /**
     * Use the Supabase auth.users.email (server-of-record) when available, else
     * the email captured in the registration form. We strip the +student /
     * +business / +other_user alias so the table stores the user's real address.
     */
    private String pickEmail(UUID userId, Map<String, Object> reg) {
        String supabaseEmail = supabaseAdminService.getUserEmail(userId);
        String chosen = supabaseEmail != null ? supabaseEmail : str(reg.get("email"), "");
        return stripAlias(chosen);
    }

    private static String stripAlias(String email) {
        if (email == null) return null;
        int plus = email.indexOf('+');
        int at = email.indexOf('@');
        if (plus < 0 || at < 0 || plus >= at) return email;
        String tag = email.substring(plus + 1, at);
        if (tag.equals("student") || tag.equals("business") || tag.equals("other_user")) {
            return email.substring(0, plus) + email.substring(at);
        }
        return email;
    }

    private static AuthProvider authProvider(Map<String, Object> reg) {
        Object v = reg.get("authProvider");
        if (v == null) return AuthProvider.EMAIL;
        try {
            return AuthProvider.valueOf(String.valueOf(v).toUpperCase());
        } catch (IllegalArgumentException e) {
            return AuthProvider.EMAIL;
        }
    }

    private static Gender gender(Object o) {
        if (o == null) return null;
        try {
            return Gender.valueOf(String.valueOf(o).toUpperCase());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static DegreeLevel degree(Object o) {
        if (o == null) return null;
        try {
            return DegreeLevel.valueOf(String.valueOf(o).toUpperCase());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static CompanySize companySize(Object o) {
        if (o == null) return null;
        try {
            return CompanySize.valueOf(String.valueOf(o).toUpperCase());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static String str(Object o, String fallback) {
        if (o == null) return fallback;
        String s = String.valueOf(o);
        return s.isEmpty() ? fallback : s;
    }

    private static Boolean bool(Object o) {
        if (o == null) return false;
        if (o instanceof Boolean b) return b;
        return Boolean.parseBoolean(String.valueOf(o));
    }

    private static Short shortVal(Object o) {
        if (o == null) return null;
        try {
            return Short.valueOf(String.valueOf(o).split("\\.")[0]);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static LocalDate date(Object o) {
        if (o == null) return null;
        try {
            return LocalDate.parse(String.valueOf(o));
        } catch (Exception e) {
            return null;
        }
    }

    private static BigDecimal decimal(Object o) {
        if (o == null) return null;
        try {
            return new BigDecimal(String.valueOf(o));
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
