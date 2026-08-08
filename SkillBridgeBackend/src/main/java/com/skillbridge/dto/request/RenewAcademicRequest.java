package com.skillbridge.dto.request;

import com.skillbridge.model.DegreeLevel;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
public class RenewAcademicRequest {
    private DegreeLevel degreeLevel;
    private String universityName;
    @NotBlank
    private String studentCardUrl;
    private String email;
}
