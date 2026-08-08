package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;
import java.time.LocalDate;

/**
 * Request body for POST /api/other-users
 * Called by the frontend after sign-up, before payment.
 * user_id from JWT. isActive will be set to false until payment confirmed.
 */

@Data
public class CreateOtherUserRequest {
    @NotBlank private String email;
    @NotBlank private String authProvider;
    @NotBlank @Size(max = 100) private String firstName;
    @NotBlank @Size(max = 100) private String lastName;
    private String phone;
    private LocalDate dateOfBirth;
    private String gender;
    @NotBlank private String city;
    @NotBlank private String country;
    @NotBlank private String address;
    @Size(max = 20) private String postalCode;
    private String bio;

    /** Required: user's current job title or profession. */
    @NotBlank @Size(max = 200) private String occupation;

    private Short workExperienceYears;
    private String cvUrl;

    // ── Profile visibility preferences (set at signup, can be changed later) ──

    /** Hide profile from guests. Default: false. Businesses always see the profile. */
    private Boolean hiddenFromGuests;

    /** Hide profile from students. Default: false. */
    private Boolean hiddenFromStudents;

    /** Hide profile from other_users. Default: false. */
    private Boolean hiddenFromOtherUsers;
}
