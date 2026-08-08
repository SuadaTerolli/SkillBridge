package com.skillbridge.service.impl;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import lombok.RequiredArgsConstructor;
import com.skillbridge.service.OtherUserService;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.ReviewRepository;
import com.skillbridge.repository.UserSkillRepository;
import com.skillbridge.repository.ProfileVisibilityRepository;
import com.skillbridge.repository.SkillRepository;
import com.skillbridge.service.EmailService;
import com.skillbridge.service.SupabaseAdminService;
import com.skillbridge.dto.request.CreateOtherUserRequest;
import com.skillbridge.dto.response.OtherUserPublicResponse;
import com.skillbridge.dto.response.OtherUserResponse;
import com.skillbridge.dto.response.ReviewResponse;
import com.skillbridge.dto.response.SkillResponse;
import com.skillbridge.dto.request.UpdateOtherUserRequest;
import com.skillbridge.dto.request.UpdateProfileVisibilityRequest;
import com.skillbridge.model.OtherUser;
import com.skillbridge.model.ProfileVisibility;
import com.skillbridge.model.Review;
import com.skillbridge.model.UserSkill;
import com.skillbridge.model.Skill;
import com.skillbridge.model.AuthProvider;
import com.skillbridge.model.Gender;
import com.skillbridge.model.UserType;
import com.skillbridge.exception.NotFoundException;
import com.skillbridge.exception.ConflictException;
import com.skillbridge.exception.ForbiddenException;
import java.util.List;
import java.util.UUID;
import java.util.Optional;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class OtherUserServiceImpl implements OtherUserService {
    private final OtherUserRepository otherUserRepository;
    private final ReviewRepository reviewRepository;
    private final UserSkillRepository userSkillRepository;
    private final ProfileVisibilityRepository profileVisibilityRepository;
    private final SkillRepository skillRepository;
    private final SupabaseAdminService supabaseAdminService;
    private final EmailService emailService;
    private final com.skillbridge.service.UserDeletionService userDeletionService;

    @Override
    public OtherUserResponse createOtherUser(CreateOtherUserRequest request, UUID userId) {
        if (otherUserRepository.existsById(userId)) {
            throw new ConflictException("Other user already exists");
        }
        OtherUser otherUser = OtherUser.builder()
            .id(userId)
            .email(request.getEmail())
            .authProvider(AuthProvider.valueOf(request.getAuthProvider().toUpperCase()))
            .firstName(request.getFirstName())
            .lastName(request.getLastName())
            .phone(request.getPhone())
            .dateOfBirth(request.getDateOfBirth())
            .gender(request.getGender() != null ? Gender.valueOf(request.getGender().toUpperCase()) : null)
            .city(request.getCity())
            .country(request.getCountry())
            .address(request.getAddress() != null ? request.getAddress() : "")
            .postalCode(request.getPostalCode() != null ? request.getPostalCode() : "")
            .bio(request.getBio())
            .occupation(request.getOccupation())
            .workExperienceYears(request.getWorkExperienceYears())
            .cvUrl(request.getCvUrl())
            .isActive(false) // payment pending
            .build();
        otherUser = otherUserRepository.save(otherUser);

        // Create profile visibility preferences chosen at signup
        ProfileVisibility visibility = ProfileVisibility.builder()
            .userId(userId)
            .userType(UserType.OTHER_USER)
            .hiddenFromGuests(Boolean.TRUE.equals(request.getHiddenFromGuests()))
            .hiddenFromStudents(Boolean.TRUE.equals(request.getHiddenFromStudents()))
            .hiddenFromOtherUsers(Boolean.TRUE.equals(request.getHiddenFromOtherUsers()))
            .build();
        profileVisibilityRepository.save(visibility);

        // Send welcome email (account is inactive until payment)
        emailService.sendWelcome(request.getEmail(), request.getFirstName(), "other_user");

        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(userId, UserType.OTHER_USER);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(userId, UserType.OTHER_USER);
        return OtherUserResponse.fromEntity(otherUser, averageStars, reviewCount);
    }

    @Override
    public OtherUserResponse getMyProfile(UUID userId) {
        OtherUser otherUser = otherUserRepository.findById(userId).orElseThrow(() -> new NotFoundException("Other user not found"));
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(userId, UserType.OTHER_USER);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(userId, UserType.OTHER_USER);
        return OtherUserResponse.fromEntity(otherUser, averageStars, reviewCount);
    }

    @Override
    public OtherUserResponse updateMyProfile(UUID userId, UpdateOtherUserRequest request) {
        OtherUser otherUser = otherUserRepository.findById(userId).orElseThrow(() -> new NotFoundException("Other user not found"));
        if (request.getFirstName() != null) otherUser.setFirstName(request.getFirstName());
        if (request.getLastName() != null) otherUser.setLastName(request.getLastName());
        if (request.getPhone() != null) otherUser.setPhone(request.getPhone());
        if (request.getAvatarUrl() != null) otherUser.setAvatarUrl(request.getAvatarUrl());
        if (request.getDateOfBirth() != null) otherUser.setDateOfBirth(request.getDateOfBirth());
        if (request.getGender() != null) otherUser.setGender(Gender.valueOf(request.getGender().toUpperCase()));
        if (request.getCity() != null) otherUser.setCity(request.getCity());
        if (request.getCountry() != null) otherUser.setCountry(request.getCountry());
        if (request.getAddress() != null) otherUser.setAddress(request.getAddress());
        if (request.getBio() != null) otherUser.setBio(request.getBio());
        if (request.getOccupation() != null) otherUser.setOccupation(request.getOccupation());
        if (request.getWorkExperienceYears() != null) otherUser.setWorkExperienceYears(request.getWorkExperienceYears());
        if (request.getCvUrl() != null) otherUser.setCvUrl(request.getCvUrl());
        otherUser = otherUserRepository.save(otherUser);
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(userId, UserType.OTHER_USER);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(userId, UserType.OTHER_USER);
        return OtherUserResponse.fromEntity(otherUser, averageStars, reviewCount);
    }

    @Override
    @Transactional(readOnly = true)
    public OtherUserPublicResponse getPublicProfile(UUID profileId, UUID requesterId, String requesterType) {
        // Keep the Hibernate session open across the mapping step below —
        // ReviewResponse.fromEntity touches Review.job (LAZY) and would
        // otherwise throw LazyInitializationException under
        // spring.jpa.open-in-view=false (application.properties).
        OtherUser otherUser = otherUserRepository.findById(profileId).orElseThrow(() -> new NotFoundException("Other user not found"));
        if (!"business".equals(requesterType)) {
            Optional<ProfileVisibility> visibility = profileVisibilityRepository.findByUserIdAndUserType(profileId, com.skillbridge.model.UserType.OTHER_USER);
            if (visibility.isPresent()) {
                ProfileVisibility v = visibility.get();
                if (requesterType == null && Boolean.TRUE.equals(v.getHiddenFromGuests())) {
                    throw new ForbiddenException("Profile is hidden from guests");
                }
                if ("student".equals(requesterType) && Boolean.TRUE.equals(v.getHiddenFromStudents())) {
                    throw new ForbiddenException("Profile is hidden from students");
                }
                if ("other_user".equals(requesterType) && Boolean.TRUE.equals(v.getHiddenFromOtherUsers())) {
                    throw new ForbiddenException("Profile is hidden from other users");
                }
            }
        }
        List<UserSkill> userSkills = userSkillRepository.findAllByUserIdAndUserType(profileId, UserType.OTHER_USER);
        List<SkillResponse> skills = userSkills.stream()
            .map(us -> skillRepository.findById(us.getId().getSkillId()).map(SkillResponse::fromEntity).orElse(null))
            .filter(java.util.Objects::nonNull)
            .collect(Collectors.toList());
        List<Review> reviews = reviewRepository.findAllByRevieweeIdAndRevieweeType(profileId, UserType.OTHER_USER);
        List<ReviewResponse> reviewResponses = reviews.stream()
            .map(r -> ReviewResponse.fromEntity(r, null, null, null))
            .collect(Collectors.toList());
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(profileId, UserType.OTHER_USER);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(profileId, UserType.OTHER_USER);
        return OtherUserPublicResponse.fromEntity(otherUser, skills, reviewResponses, averageStars, reviewCount);
    }

    @Override
    public void deleteAccount(UUID userId) {
        if (!otherUserRepository.existsById(userId)) {
            throw new NotFoundException("Other user not found");
        }
        userDeletionService.deleteUser(userId, com.skillbridge.model.UserType.OTHER_USER);
    }

    @Override
    public List<OtherUserResponse> listAll(String city) {
        List<OtherUser> otherUsers = otherUserRepository.findAll();
        if (city != null) {
            otherUsers = otherUsers.stream().filter(o -> city.equals(o.getCity())).collect(Collectors.toList());
        }
        return otherUsers.stream()
            .map(o -> {
                Double avg = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(o.getId(), UserType.OTHER_USER);
                Integer count = reviewRepository.countByRevieweeIdAndRevieweeType(o.getId(), UserType.OTHER_USER);
                return OtherUserResponse.fromEntity(o, avg, count);
            })
            .collect(Collectors.toList());
    }

    @Override
    public void updateProfileVisibility(UUID userId, UpdateProfileVisibilityRequest request) {
        ProfileVisibility visibility = profileVisibilityRepository.findByUserIdAndUserType(userId, UserType.OTHER_USER)
            .orElse(ProfileVisibility.builder().userId(userId).userType(UserType.OTHER_USER).build());
        if (request.getHiddenFromGuests() != null) visibility.setHiddenFromGuests(request.getHiddenFromGuests());
        if (request.getHiddenFromStudents() != null) visibility.setHiddenFromStudents(request.getHiddenFromStudents());
        if (request.getHiddenFromOtherUsers() != null) visibility.setHiddenFromOtherUsers(request.getHiddenFromOtherUsers());
        profileVisibilityRepository.save(visibility);
    }

    @Override
    public java.util.Map<String, Boolean> getProfileVisibility(UUID userId) {
        ProfileVisibility v = profileVisibilityRepository
            .findByUserIdAndUserType(userId, UserType.OTHER_USER)
            .orElse(null);
        java.util.Map<String, Boolean> out = new java.util.HashMap<>();
        out.put("hiddenFromGuests", v != null && Boolean.TRUE.equals(v.getHiddenFromGuests()));
        out.put("hiddenFromStudents", v != null && Boolean.TRUE.equals(v.getHiddenFromStudents()));
        out.put("hiddenFromOtherUsers", v != null && Boolean.TRUE.equals(v.getHiddenFromOtherUsers()));
        return out;
    }

    @Override
    public List<OtherUserPublicResponse> listPublic(String search, UUID requesterId, String requesterType) {
        // Only active subscribers appear in public listings.
        List<OtherUser> users = otherUserRepository.findAll().stream()
            .filter(o -> Boolean.TRUE.equals(o.getIsActive()))
            .collect(Collectors.toList());

        if (search != null && !search.isBlank()) {
            String q = search.toLowerCase().trim();
            users = users.stream().filter(o ->
                (o.getFirstName() != null && o.getFirstName().toLowerCase().contains(q))
             || (o.getLastName() != null && o.getLastName().toLowerCase().contains(q))
             || (o.getCity() != null && o.getCity().toLowerCase().contains(q))
             || (o.getOccupation() != null && o.getOccupation().toLowerCase().contains(q)))
                .collect(Collectors.toList());
        }

        // Businesses see everyone; everyone else respects privacy flags.
        if (!"business".equals(requesterType)) {
            users = users.stream().filter(o -> {
                ProfileVisibility v = profileVisibilityRepository
                    .findByUserIdAndUserType(o.getId(), UserType.OTHER_USER)
                    .orElse(null);
                if (v == null) return true;
                if (requesterType == null && Boolean.TRUE.equals(v.getHiddenFromGuests())) return false;
                if ("student".equals(requesterType) && Boolean.TRUE.equals(v.getHiddenFromStudents())) return false;
                if ("other_user".equals(requesterType) && Boolean.TRUE.equals(v.getHiddenFromOtherUsers())) return false;
                return true;
            }).collect(Collectors.toList());
        }

        // Batched review aggregate — same fix as BusinessServiceImpl
        // .listPublic + StudentServiceImpl.listPublic. One DB
        // round-trip for the whole page instead of 2×N per-row queries.
        java.util.Map<UUID, double[]> agg = new java.util.HashMap<>();
        if (!users.isEmpty()) {
            try {
                java.util.List<UUID> ids = users.stream()
                    .map(OtherUser::getId)
                    .collect(Collectors.toList());
                for (Object[] row : reviewRepository.aggregateByRevieweeIds(UserType.OTHER_USER, ids)) {
                    UUID id = (UUID) row[0];
                    Double avg = row[1] == null ? null : ((Number) row[1]).doubleValue();
                    Long count = row[2] == null ? 0L : ((Number) row[2]).longValue();
                    agg.put(id, new double[] { avg == null ? Double.NaN : avg, count.doubleValue() });
                }
            } catch (Exception e) {
                // Serve the listing without ratings rather than 500-ing
                // the whole page if the aggregate query has any runtime
                // issue. See matching block in BusinessServiceImpl.
                System.err.println("[other-user listPublic] review aggregate failed: " + e.getMessage());
            }
        }
        return users.stream().map(o -> {
            double[] pair = agg.get(o.getId());
            Double avg = (pair == null || Double.isNaN(pair[0])) ? null : pair[0];
            Integer count = pair == null ? 0 : (int) pair[1];
            return OtherUserPublicResponse.fromEntity(o,
                java.util.Collections.emptyList(),
                java.util.Collections.emptyList(),
                avg, count);
        }).collect(Collectors.toList());
    }
}
