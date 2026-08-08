package com.skillbridge.dto.request;

import jakarta.validation.constraints.*;
import lombok.Data;
import java.math.BigDecimal;

/**
 * Request body for PUT /api/businesses/me — patch-style update (all fields optional).
 * email and authProvider cannot be changed after registration, so they are excluded.
 *
 * In BusinessServiceImpl.updateMyProfile(), for each field below:
 * if (request.getFieldName() != null) business.setFieldName(request.getFieldName());
 *
 * Then save and return BusinessResponse.
 */

@Data
public class UpdateBusinessRequest {
    @Size(max = 255) private String businessName;
    @Size(max = 200) private String contactPersonName;
    private String phone;
    private String description;
    private String industry;
    private String websiteUrl;
    private String contactEmail;
    private String contactPhone;
    private String businessAddress;
    private String businessCity;
    private String businessCountry;
    private String postalCode;
    private String taxId;
    private String companySize;
    private Short foundedYear;
    private String logoUrl;
    private String avatarUrl;
    /**
     * Map-pinned location. The Business entity stores both with
     * 9-decimal precision (good for a metre-or-so accuracy). Previously
     * missing from this DTO, which is why the map coordinates the user
     * picked were silently dropped on every save.
     */
    private BigDecimal latitude;
    private BigDecimal longitude;
}
