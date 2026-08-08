package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;
import java.time.LocalDate;

/**
 * Request body for PUT /api/students/me
 * All fields are optional (user updates only what they changed).
 * user_id comes from JWT. email, approvalStatus, createdAt cannot be changed here.
 */

@Data
public class UpdateStudentRequest {
    private String firstName;
    private String lastName;
    private String phone;
    private LocalDate dateOfBirth;
    private String gender;
    private String city;
    private String country;
    private String address;
    private String bio;
    private String universityName;
    private String fieldOfStudy;
    private String degreeLevel;
    private Short enrollmentYear;
    // Relaxed from 2020–2040. The user asked for "no limits"; this is
    // still a sane fence against typos (year 0, year 9999) but wide
    // enough never to refuse a legitimate update.
    @Min(1900) @Max(2100) private Short graduationYear;
    private String cvUrl;
    private String avatarUrl;
    /**
     * Student card photo. Used by the frontend's post-signin handoff:
     * when a student finishes signing up, the file is held in
     * AsyncStorage as a base64 blob, then uploaded to Supabase Storage
     * the moment the student signs in for the first time — and the
     * resulting URL is pushed back here so the admin can actually see
     * what to approve. Without this field, the URL stays null
     * forever and admins have nothing to verify.
     */
    private String studentCardUrl;
}
