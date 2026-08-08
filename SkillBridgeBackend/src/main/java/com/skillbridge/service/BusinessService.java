package com.skillbridge.service;

import com.skillbridge.dto.request.CreateBusinessRequest;
import com.skillbridge.dto.response.BusinessPublicResponse;
import com.skillbridge.dto.response.BusinessResponse;
import com.skillbridge.dto.request.UpdateBusinessRequest;

import java.util.List;
import java.util.UUID;

/**
 * Service for business account management and profile operations.
 *
 * createBusiness(CreateBusinessRequest request, UUID userId):
 *   - Check no business already exists for this userId → 409
 *   - If request.contactEmail is null → set it to request.email (login email)
 *   - Map to Business entity, set isActive = false (payment pending)
 *   - Save and return BusinessResponse
 *
 * getMyProfile(UUID userId):
 *   - Fetch by id → 404 if not found
 *   - Include averageStars (reviews received by this business)
 *   - Return BusinessResponse
 *
 * updateMyProfile(UUID userId, request):
 *   - Patch-style update: only change non-null fields
 *   - Save and return BusinessResponse
 *
 * getPublicProfile(UUID businessId):
 *   - Fetch by id → 404
 *   - Include reviews, averageStars
 *   - Return BusinessPublicResponse
 *
 * listPublic(String city, String industry, String nameQuery):
 *   - Return all active businesses (isActive = true)
 *   - Filter by city, industry, name search if provided
 *   - Return simplified List<BusinessPublicResponse> (no reviews in list, only in detail)
 *
 * deleteAccount(UUID userId):
 *   - Delete from businesses table
 *   - Call SupabaseAdminService.deleteAuthUser(userId)
 *
 * listAll():
 *   - Admin: all businesses regardless of isActive
 *   - Return List<BusinessResponse>
 */

public interface BusinessService {
    BusinessResponse createBusiness(CreateBusinessRequest request, UUID userId);
    BusinessResponse getMyProfile(UUID userId);
    BusinessResponse updateMyProfile(UUID userId, UpdateBusinessRequest request);
    BusinessPublicResponse getPublicProfile(UUID businessId);
    List<BusinessPublicResponse> listPublic(String city, String industry, String nameQuery);
    void deleteAccount(UUID userId);
    List<BusinessResponse> listAll();
}
