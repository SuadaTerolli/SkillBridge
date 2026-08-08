package com.skillbridge.dto.request;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
public class UpgradeToPaidRequest {
    @NotBlank
    private String userType;
}
