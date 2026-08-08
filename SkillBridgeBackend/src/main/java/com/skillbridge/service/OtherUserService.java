package com.skillbridge.service;

import com.skillbridge.dto.request.CreateOtherUserRequest;
import com.skillbridge.dto.response.OtherUserPublicResponse;
import com.skillbridge.dto.response.OtherUserResponse;
import com.skillbridge.dto.request.UpdateOtherUserRequest;
import com.skillbridge.dto.request.UpdateProfileVisibilityRequest;

import java.util.List;
import java.util.UUID;

/**
 * Service for other_user account management.
 * Same structure as StudentService but simpler (no approval flow).
 *
 * createOtherUser(CreateOtherUserRequest request, UUID userId):
 *   - Check no other_user exists for this userId → 409
 *   - Set isActive = false (payment pending)
 *   - Save and return OtherUserResponse
 *
 * getMyProfile(UUID userId): standard fetch
 *
 * updateMyProfile(UUID userId, request): patch update
 *
 * getPublicProfile(UUID profileId, UUID requesterId, String requesterType):
 *   - Same visibility check as StudentService.getPublicProfile()
 *   - Return OtherUserPublicResponse with skills, reviews, averageStars
 *
 * deleteAccount(UUID userId):
 *   - Delete from other_users, call SupabaseAdminService.deleteAuthUser()
 *
 * listAll(String city): admin list, all other_users
 */

public interface OtherUserService {
    OtherUserResponse createOtherUser(CreateOtherUserRequest request, UUID userId);
    OtherUserResponse getMyProfile(UUID userId);
    OtherUserResponse updateMyProfile(UUID userId, UpdateOtherUserRequest request);
    OtherUserPublicResponse getPublicProfile(UUID profileId, UUID requesterId, String requesterType);
    void deleteAccount(UUID userId);
    List<OtherUserResponse> listAll(String city);
    void updateProfileVisibility(UUID userId, UpdateProfileVisibilityRequest request);
    /** Read current other-user's privacy flags. Defaults missing rows to all-false. */
    java.util.Map<String, Boolean> getProfileVisibility(UUID userId);
    /**
     * Public listing of other-users for guest or cross-role search. Filters out
     * users whose ProfileVisibility hides them from the requester's role.
     */
    List<OtherUserPublicResponse> listPublic(String search, UUID requesterId, String requesterType);
}
