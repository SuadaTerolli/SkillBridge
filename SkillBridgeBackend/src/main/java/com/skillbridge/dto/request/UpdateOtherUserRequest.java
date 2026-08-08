package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;
import java.time.LocalDate;

/**
 * Request body for PUT /api/other-users/me — patch-style update (all fields optional).
 * email and authProvider cannot be changed after registration, so they are excluded.
 *
 * In OtherUserServiceImpl.updateMyProfile(), for each field below:
 *   if (request.getFieldName() != null) otherUser.setFieldName(request.getFieldName());
 *
 * Then save and return OtherUserResponse.
 */
@Data
public class UpdateOtherUserRequest {
    private String firstName;
    private String lastName;
    private String phone;
    private LocalDate dateOfBirth;
    private String gender;
    @Size(max = 200) private String occupation;
    private Short workExperienceYears;
    private String city;
    private String country;
    private String address;
    private String bio;
    private String cvUrl;
    private String avatarUrl;
}
