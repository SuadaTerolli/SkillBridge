package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;

/**
 * Request body for POST /api/businesses
 * Called by frontend after sign-up, before payment.
 * user_id from JWT. isActive = false until payment confirmed.
 *
 * contactEmail: if not provided by user, backend pre-fills it with the login email
 * (extracted from JWT claims or passed in the request).
 */

@Data
public class CreateBusinessRequest {
    @NotBlank private String email;
    @NotBlank private String authProvider;
    @NotBlank @Size(max = 255) private String businessName;
    @Size(max = 200) private String contactPersonName; // optional at sign-up
    private String phone;
    private String logoUrl;
    private String description;
    private String industry;
    private String websiteUrl;
    private String contactEmail;         // pre-filled with login email if null
    private String contactPhone;
    @NotBlank private String businessAddress;
    @NotBlank private String businessCity;
    @NotBlank private String businessCountry;
    @Size(max = 20) private String postalCode;
    private String taxId;
    private String companySize;
    private Short foundedYear;

    /**
     * Geographic coordinates for the Google Maps pin on the business profile.
     * User selects location via the Google Maps picker in the registration form.
     * Both are optional — can be set/updated from the profile settings later.
     */
    private java.math.BigDecimal latitude;
    private java.math.BigDecimal longitude;
}
