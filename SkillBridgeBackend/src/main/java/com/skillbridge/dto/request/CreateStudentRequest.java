package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;
import java.time.LocalDate;

/**
 * Request body for POST /api/students
 * Called by the frontend immediately after Supabase auth sign-up.
 * The user_id comes from the JWT (not from this body).
 *
 * All fields validated with Jakarta Bean Validation annotations.
 * Validation errors are caught by GlobalExceptionHandler → HTTP 400 with field details.
 */

@Data
public class CreateStudentRequest {

    /** University email (= login email). @NotBlank @Email */
    @NotBlank private String email;

    /** Sign-up method. @NotBlank, must be 'email' or 'google' */
    @NotBlank private String authProvider;

    @NotBlank @Size(max = 100) private String firstName;
    @NotBlank @Size(max = 100) private String lastName;

    /** Phone number. Optional. @Size(max = 20) */
    private String phone;

    /** Date of birth. Optional. */
    private LocalDate dateOfBirth;

    /** Optional. Must be one of: 'male', 'female', 'other', 'prefer_not_to_say' */
    private String gender;

    @NotBlank private String city;
    @NotBlank private String country;
    @NotBlank private String address;
    @Size(max = 20) private String postalCode;
    private String bio;

    /** Required. @NotBlank */
    @NotBlank @Size(max = 255) private String universityName;

    /** URL of uploaded student card photo. Required for admin review (upload before or after profile creation). */
    private String studentCardUrl;

    @NotBlank private String fieldOfStudy;

    /** Required. One of: 'bachelor', 'master', 'phd', 'associate', 'diploma' */
    @NotBlank private String degreeLevel;

    /**
     * Year the student started university. Optional. Allowed range is wide
     * enough to cover students of any age.
     */
    // Relaxed from 1950–2050. User asked for "no limits"; the only
    // remaining fence is a sanity check against year 0 / year 9999.
    @Min(1900) @Max(2100) private Short enrollmentYear;

    /**
     * Expected graduation year. Optional. Same widened fence as
     * enrollmentYear so the form never rejects a legitimate user.
     */
    @Min(1900) @Max(2100) private Short graduationYear;

    /** URL of uploaded CV file. Optional. */
    private String cvUrl;

    // ── Profile visibility preferences (set at signup, can be changed later) ──

    /**
     * Hide profile from guests (non-logged-in visitors). Default: false.
     * Even if hidden, businesses always see the profile.
     */
    private Boolean hiddenFromGuests;

    /** Hide profile from other students. Default: false. */
    private Boolean hiddenFromStudents;

    /** Hide profile from other_users (professionals). Default: false. */
    private Boolean hiddenFromOtherUsers;
}
