package com.skillbridge.controller;

import com.skillbridge.service.BusinessService;
import com.skillbridge.dto.request.CreateBusinessRequest;
import com.skillbridge.dto.request.UpdateBusinessRequest;
import com.skillbridge.dto.response.BusinessPublicResponse;
import com.skillbridge.dto.response.BusinessResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * REST controller for business profile endpoints.
 * @RequestMapping("/api/businesses")
 *
 * Endpoints:
 *   POST   /api/businesses              → createBusiness (201) [auth required]
 *   GET    /api/businesses/me           → getMyProfile (200) [auth required]
 *   PUT    /api/businesses/me           → updateMyProfile (200) [auth required]
 *   GET    /api/businesses/{id}/public  → getPublicProfile (200) [no auth required]
 *   GET    /api/businesses              → listPublic (200) [no auth required]
 *                                         Query params: city, industry, name
 *   DELETE /api/businesses/me          → deleteAccount (204) [auth required]
 *
 * GET /api/businesses and GET /api/businesses/{id}/public are public (no auth).
 */

@RestController
@RequestMapping("/api/businesses")
@RequiredArgsConstructor
public class BusinessController {
    private final BusinessService businessService;

    @PostMapping
    public ResponseEntity<BusinessResponse> createBusiness(
            @Valid @RequestBody CreateBusinessRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(businessService.createBusiness(request, userId));
    }

    @GetMapping("/me")
    public ResponseEntity<BusinessResponse> getMyProfile(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(businessService.getMyProfile(userId));
    }

    @PutMapping("/me")
    public ResponseEntity<BusinessResponse> updateMyProfile(
            @Valid @RequestBody UpdateBusinessRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(businessService.updateMyProfile(userId, request));
    }

    @GetMapping("/{id}/public")
    public ResponseEntity<BusinessPublicResponse> getPublicProfile(@PathVariable UUID id) {
        return ResponseEntity.ok(businessService.getPublicProfile(id));
    }

    @GetMapping
    public ResponseEntity<List<BusinessPublicResponse>> listPublic(
            @RequestParam(required = false) String city,
            @RequestParam(required = false) String industry,
            @RequestParam(required = false) String name) {
        return ResponseEntity.ok(businessService.listPublic(city, industry, name));
    }

    @DeleteMapping("/me")
    public ResponseEntity<Void> deleteAccount(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        businessService.deleteAccount(userId);
        return ResponseEntity.noContent().build();
    }
}
