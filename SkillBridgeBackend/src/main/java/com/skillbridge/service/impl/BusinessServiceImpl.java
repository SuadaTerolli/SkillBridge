package com.skillbridge.service.impl;

import com.skillbridge.dto.request.UpdateBusinessRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import lombok.RequiredArgsConstructor;
import com.skillbridge.service.BusinessService;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.repository.ReviewRepository;
import com.skillbridge.service.EmailService;
import com.skillbridge.service.NotificationService;
import com.skillbridge.service.SupabaseAdminService;
import com.skillbridge.dto.request.CreateBusinessRequest;
import com.skillbridge.dto.response.BusinessPublicResponse;
import com.skillbridge.dto.response.BusinessResponse;
import com.skillbridge.dto.response.ReviewResponse;
import com.skillbridge.model.AuthProvider;
import com.skillbridge.model.Business;
import com.skillbridge.model.CompanySize;
import com.skillbridge.model.Review;
import com.skillbridge.exception.NotFoundException;
import com.skillbridge.exception.ConflictException;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class BusinessServiceImpl implements BusinessService {
    private final BusinessRepository businessRepository;
    private final ReviewRepository reviewRepository;
    private final NotificationService notificationService;
    private final SupabaseAdminService supabaseAdminService;
    private final EmailService emailService;
    private final com.skillbridge.service.UserDeletionService userDeletionService;

    @Override
    public BusinessResponse createBusiness(CreateBusinessRequest request, UUID userId) {
        if (businessRepository.existsById(userId)) {
            throw new ConflictException("Business already exists");
        }
        String contactEmail = request.getContactEmail() != null ? request.getContactEmail() : request.getEmail();
        Business business = Business.builder()
            .id(userId)
            .email(request.getEmail())
            .authProvider(AuthProvider.valueOf(request.getAuthProvider().toUpperCase()))
            .businessName(request.getBusinessName())
            .contactPersonName(request.getContactPersonName())
            .phone(request.getPhone())
            .logoUrl(request.getLogoUrl())
            .description(request.getDescription())
            .industry(request.getIndustry())
            .websiteUrl(request.getWebsiteUrl())
            .contactEmail(contactEmail)
            .businessCity(request.getBusinessCity())
            .businessCountry(request.getBusinessCountry())
            .address(request.getBusinessAddress())
            .postalCode(request.getPostalCode() != null ? request.getPostalCode() : "")
            .latitude(request.getLatitude())
            .longitude(request.getLongitude())
            .taxId(request.getTaxId())
            .companySize(request.getCompanySize() != null ? CompanySize.valueOf(request.getCompanySize().toUpperCase()) : null)
            .foundedYear(request.getFoundedYear())
            .isActive(false) // payment pending
            .build();
        business = businessRepository.save(business);
        // Send welcome email (account inactive until payment)
        emailService.sendWelcome(request.getEmail(), request.getBusinessName(), "business");
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(userId, com.skillbridge.model.UserType.BUSINESS);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(userId, com.skillbridge.model.UserType.BUSINESS);
        return BusinessResponse.fromEntity(business, averageStars, reviewCount);
    }

    @Override
    public BusinessResponse getMyProfile(UUID userId) {
        Business business = businessRepository.findById(userId).orElseThrow(() -> new NotFoundException("Business not found"));
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(userId, com.skillbridge.model.UserType.BUSINESS);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(userId, com.skillbridge.model.UserType.BUSINESS);
        return BusinessResponse.fromEntity(business, averageStars, reviewCount);
    }

    @Override
    public BusinessResponse updateMyProfile(UUID userId, UpdateBusinessRequest request) {
        Business business = businessRepository.findById(userId).orElseThrow(() -> new NotFoundException("Business not found"));
        if (request.getBusinessName() != null) business.setBusinessName(request.getBusinessName());
        if (request.getContactPersonName() != null) business.setContactPersonName(request.getContactPersonName());
        if (request.getPhone() != null) business.setPhone(request.getPhone());
        if (request.getLogoUrl() != null) business.setLogoUrl(request.getLogoUrl());
        if (request.getDescription() != null) business.setDescription(request.getDescription());
        if (request.getIndustry() != null) business.setIndustry(request.getIndustry());
        if (request.getWebsiteUrl() != null) business.setWebsiteUrl(request.getWebsiteUrl());
        if (request.getContactEmail() != null) business.setContactEmail(request.getContactEmail());
        if (request.getBusinessCity() != null) business.setBusinessCity(request.getBusinessCity());
        if (request.getBusinessCountry() != null) business.setBusinessCountry(request.getBusinessCountry());
        if (request.getBusinessAddress() != null) business.setAddress(request.getBusinessAddress());
        if (request.getPostalCode() != null) business.setPostalCode(request.getPostalCode());
        if (request.getTaxId() != null) business.setTaxId(request.getTaxId());
        if (request.getCompanySize() != null) business.setCompanySize(CompanySize.valueOf(request.getCompanySize().toUpperCase()));
        if (request.getFoundedYear() != null) business.setFoundedYear(request.getFoundedYear());
        // Map coordinates were silently dropped before — the DTO didn't
        // carry them. Now copy them through so the saved business row
        // matches the pin the user dropped on the map.
        if (request.getLatitude() != null) business.setLatitude(request.getLatitude());
        if (request.getLongitude() != null) business.setLongitude(request.getLongitude());
        business = businessRepository.save(business);
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(userId, com.skillbridge.model.UserType.BUSINESS);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(userId, com.skillbridge.model.UserType.BUSINESS);
        return BusinessResponse.fromEntity(business, averageStars, reviewCount);
    }

    @Override
    @Transactional(readOnly = true)
    public BusinessPublicResponse getPublicProfile(UUID businessId) {
        // @Transactional keeps the Hibernate session open while we map
        // Review entities to DTOs below. Review.job is LAZY and
        // ReviewResponse.fromEntity touches `entity.getJob().getId()`,
        // which would otherwise throw LazyInitializationException
        // (spring.jpa.open-in-view=false in application.properties).
        Business business = businessRepository.findById(businessId).orElseThrow(() -> new NotFoundException("Business not found"));
        List<Review> reviews = reviewRepository.findAllByRevieweeIdAndRevieweeType(businessId, com.skillbridge.model.UserType.BUSINESS);
        List<ReviewResponse> reviewResponses = reviews.stream()
            .map(r -> ReviewResponse.fromEntity(r, null, null, null))
            .collect(Collectors.toList());
        Double averageStars = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(businessId, com.skillbridge.model.UserType.BUSINESS);
        Integer reviewCount = reviewRepository.countByRevieweeIdAndRevieweeType(businessId, com.skillbridge.model.UserType.BUSINESS);
        return BusinessPublicResponse.fromEntity(business, reviewResponses, averageStars, reviewCount);
    }

    @Override
    public List<BusinessPublicResponse> listPublic(String city, String industry, String nameQuery) {
        // Show ALL businesses, not just isActive=true. We used to filter by
        // `isActive` to hide pending-payment businesses from the public list,
        // but during testing the very first business a user creates sits at
        // `isActive=false` until PayPal sandbox checkout completes — and that
        // makes the listing look broken ("I created a business but it's not
        // there"). Listing them all is also the more honest UX: the
        // business-detail page shows whether the company is active, and
        // students don't try to send job requests to inactive shops because
        // those shops have no posted jobs.
        List<Business> businesses = businessRepository.findAll();
        if (city != null && !city.isBlank()) {
            String c = city.toLowerCase();
            businesses = businesses.stream()
                .filter(b -> b.getBusinessCity() != null && b.getBusinessCity().toLowerCase().contains(c))
                .collect(Collectors.toList());
        }
        if (industry != null && !industry.isBlank()) {
            String i = industry.toLowerCase();
            businesses = businesses.stream()
                .filter(b -> b.getIndustry() != null && b.getIndustry().toLowerCase().contains(i))
                .collect(Collectors.toList());
        }
        if (nameQuery != null && !nameQuery.isBlank()) {
            String n = nameQuery.toLowerCase();
            businesses = businesses.stream()
                .filter(b -> b.getBusinessName() != null && b.getBusinessName().toLowerCase().contains(n))
                .collect(Collectors.toList());
        }
        // Batched review aggregate — one DB round-trip returns
        // (avg, count) for every business in the list, indexed by id.
        // The previous code ran 2×N JPQL queries (one for avg, one
        // for count, per business) which on a Supabase pooler with
        // 50-150 ms RTT meant 20 businesses ≈ 40 queries ≈ multiple
        // seconds before the response could be assembled. With the
        // batched query the same listing assembles in a single
        // round-trip + one local map lookup per row.
        java.util.Map<java.util.UUID, double[]> agg = new java.util.HashMap<>();
        if (!businesses.isEmpty()) {
            try {
                java.util.List<java.util.UUID> ids = businesses.stream()
                    .map(Business::getId)
                    .collect(Collectors.toList());
                for (Object[] row : reviewRepository.aggregateByRevieweeIds(
                        com.skillbridge.model.UserType.BUSINESS, ids)) {
                    java.util.UUID id = (java.util.UUID) row[0];
                    Double avg = row[1] == null ? null : ((Number) row[1]).doubleValue();
                    Long count = row[2] == null ? 0L : ((Number) row[2]).longValue();
                    agg.put(id, new double[] { avg == null ? Double.NaN : avg, count.doubleValue() });
                }
            } catch (Exception e) {
                // If the batched aggregate fails for any reason, fall
                // through and serve the listing WITHOUT ratings rather
                // than 500-ing. The listing is more useful with avg/count
                // missing than not loading at all.
                System.err.println("[listPublic] review aggregate failed, serving without ratings: " + e.getMessage());
            }
        }
        return businesses.stream()
            .map(b -> {
                double[] pair = agg.get(b.getId());
                Double avg = (pair == null || Double.isNaN(pair[0])) ? null : pair[0];
                Integer count = pair == null ? 0 : (int) pair[1];
                return BusinessPublicResponse.fromEntity(b, List.of(), avg, count);
            })
            .collect(Collectors.toList());
    }

    @Override
    public void deleteAccount(UUID userId) {
        if (!businessRepository.existsById(userId)) {
            throw new NotFoundException("Business not found");
        }
        // Full cascade through UserDeletionService — handles posted jobs,
        // applications/requests, payments, subscriptions, auth.users, etc.
        userDeletionService.deleteUser(userId, com.skillbridge.model.UserType.BUSINESS);
    }

    @Override
    public List<BusinessResponse> listAll() {
        List<Business> businesses = businessRepository.findAll();
        return businesses.stream()
            .map(b -> {
                Double avg = reviewRepository.findAverageStarsByRevieweeIdAndRevieweeType(b.getId(), com.skillbridge.model.UserType.BUSINESS);
                Integer count = reviewRepository.countByRevieweeIdAndRevieweeType(b.getId(), com.skillbridge.model.UserType.BUSINESS);
                return BusinessResponse.fromEntity(b, avg, count);
            })
            .collect(Collectors.toList());
    }
}
