package com.skillbridge.controller;

import com.skillbridge.service.JobService;
import com.skillbridge.component.UserTypeResolver;
import com.skillbridge.dto.request.PostJobRequest;
import com.skillbridge.dto.request.UpdateJobStatusRequest;
import com.skillbridge.dto.response.JobApplicationResponse;
import com.skillbridge.dto.response.JobDetailResponse;
import com.skillbridge.dto.response.JobRequestResponse;
import com.skillbridge.dto.response.JobResponse;
import com.skillbridge.exception.BadRequestException;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * REST controller for job posting, browsing, and applications.
 * @RequestMapping("/api/jobs")
 *
 * PUBLIC ENDPOINTS (no auth):
 *   GET /api/jobs                     → listPublicJobs (200)
 *                                       Query: city, wageType, businessName, skillIds
 *
 * AUTHENTICATED ENDPOINTS:
 *   GET    /api/jobs/{id}             → getJobDetail (200)
 *   POST   /api/jobs                  → postJob (201) [business only]
 *   PUT    /api/jobs/{id}             → updateJob (200) [business, status=open only]
 *   DELETE /api/jobs/{id}             → deleteJob (204) [business, status=open OR cancelled]
 *   PATCH  /api/jobs/{id}/status      → updateJobStatus (200) [business only]
 *   POST   /api/jobs/{id}/apply       → applyToJob (201) [student/other_user only]
 *   GET    /api/jobs/{id}/applications → getApplications (200) [business only]
 *   PUT    /api/jobs/{id}/applications/{appId}/accept → acceptApplication (200) [business]
 *   PUT    /api/jobs/{id}/applications/{appId}/reject → rejectApplication (204) [business]
 *   POST   /api/jobs/{id}/request     → sendJobRequest (201) [business only]
 *                                       Body: { targetUserId, targetUserType }
 *   GET    /api/jobs/my-applications      → getMyApplications (200) [student/other_user]
 *   GET    /api/jobs/my-jobs              → getMyJobs (200) [business only]
 *   GET    /api/jobs/my-sent-requests     → getMySentRequests (200) [business only]
 *   GET    /api/jobs/my-incoming-requests → getMyIncomingRequests (200) [student/other_user]
 *   PUT    /api/jobs/job-requests/{id}/respond → respondToRequest (200) [student/other_user]
 *                                           Body: { accept: true/false }
 *
 * userType is determined by checking which DB table the userId appears in
 * (use a UserTypeResolver helper or inject all 3 user repos).
 */

@RestController
@RequestMapping("/api/jobs")
@RequiredArgsConstructor
public class JobController {
    private final JobService jobService;
    private final UserTypeResolver userTypeResolver;

    @GetMapping
    public ResponseEntity<List<JobResponse>> listPublicJobs(
            @RequestParam(required = false) String city,
            @RequestParam(required = false) String wageType,
            @RequestParam(required = false) String businessName,
            @RequestParam(required = false) List<Integer> skillIds,
            // Filter by the posting business's UUID. Used by the
            // student-side "View this business's jobs" page so the
            // worker can browse the open roles at one specific
            // business without typing the name.
            @RequestParam(required = false) UUID businessId) {
        return ResponseEntity.ok(
            jobService.listPublicJobs(city, wageType, businessName, skillIds, businessId));
    }

    @GetMapping("/{id}")
    public ResponseEntity<JobDetailResponse> getJobDetail(
            @PathVariable UUID id,
            Authentication authentication) {
        // /api/jobs/{id} is permitAll, so Spring Security may inject an
        // `AnonymousAuthenticationToken` whose principal is the String
        // "anonymousUser". A naive `(UUID) authentication.getPrincipal()`
        // cast throws ClassCastException and the frontend sees a 500
        // (rendered as the generic "Could not load job" modal). Resolve
        // the requester id defensively — only treat the principal as a
        // UUID when it actually is one.
        UUID requesterId = principalUuid(authentication);
        String requesterType = userTypeResolver.resolveUserType(requesterId);
        return ResponseEntity.ok(jobService.getJobDetail(id, requesterId, requesterType));
    }

    /** Extract the UUID from an Authentication's principal, or null if the
     *  request is anonymous / the principal isn't a UUID. Used by every
     *  controller method whose route is on a permitAll matcher so we
     *  don't crash on the anonymous-auth principal. */
    private static UUID principalUuid(Authentication authentication) {
        if (authentication == null) return null;
        Object principal = authentication.getPrincipal();
        if (principal instanceof UUID) return (UUID) principal;
        if (principal instanceof String) {
            try { return UUID.fromString((String) principal); }
            catch (IllegalArgumentException ignore) { return null; }
        }
        return null;
    }

    @PostMapping
    public ResponseEntity<JobResponse> postJob(
            @Valid @RequestBody PostJobRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(jobService.postJob(userId, request));
    }

    @PutMapping("/{id}")
    public ResponseEntity<JobResponse> updateJob(
            @PathVariable UUID id,
            @Valid @RequestBody PostJobRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(jobService.updateJob(id, userId, request));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteJob(@PathVariable UUID id, Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        jobService.deleteJob(id, userId);
        return ResponseEntity.noContent().build();
    }

    @PatchMapping("/{id}/status")
    public ResponseEntity<JobResponse> updateJobStatus(
            @PathVariable UUID id,
            @Valid @RequestBody UpdateJobStatusRequest request,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(jobService.updateJobStatus(id, userId, request));
    }

    @PostMapping("/{id}/apply")
    public ResponseEntity<JobApplicationResponse> applyToJob(
            @PathVariable UUID id,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(jobService.applyToJob(id, userId, userType));
    }

    @GetMapping("/{id}/applications")
    public ResponseEntity<List<JobApplicationResponse>> getApplications(
            @PathVariable UUID id,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(jobService.getApplicationsForJob(id, userId));
    }

    @PutMapping("/{id}/applications/{appId}/accept")
    public ResponseEntity<JobApplicationResponse> acceptApplication(
            @PathVariable UUID id,
            @PathVariable UUID appId,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(jobService.acceptApplication(id, appId, userId));
    }

    @PutMapping("/{id}/applications/{appId}/reject")
    public ResponseEntity<Void> rejectApplication(
            @PathVariable UUID id,
            @PathVariable UUID appId,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        jobService.rejectApplication(id, appId, userId);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/request")
    public ResponseEntity<Void> sendJobRequest(
            @PathVariable UUID id,
            @RequestBody(required = false) java.util.Map<String, Object> body,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        if (body == null) {
            throw new BadRequestException("Request body is required: { targetUserId, targetUserType }");
        }
        Object rawTargetId = body.get("targetUserId");
        Object rawTargetType = body.get("targetUserType");
        if (!(rawTargetId instanceof String) || ((String) rawTargetId).isBlank()) {
            throw new BadRequestException("targetUserId is required");
        }
        if (!(rawTargetType instanceof String) || ((String) rawTargetType).isBlank()) {
            throw new BadRequestException("targetUserType is required");
        }
        final UUID targetUserId;
        try {
            targetUserId = UUID.fromString((String) rawTargetId);
        } catch (IllegalArgumentException ex) {
            throw new BadRequestException("targetUserId must be a valid UUID");
        }
        jobService.sendJobRequest(id, userId, targetUserId, (String) rawTargetType);
        return ResponseEntity.status(HttpStatus.CREATED).build();
    }

    @GetMapping("/my-applications")
    public ResponseEntity<List<JobApplicationResponse>> getMyApplications(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.ok(jobService.getMyApplications(userId, userType));
    }

    @GetMapping("/my-jobs")
    public ResponseEntity<List<JobResponse>> getMyJobs(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(jobService.getMyJobs(userId));
    }

    /**
     * Every application received across every job owned by the calling
     * business. Newest first. Used by the new business-side
     * "Applications received" page (one button → one list, instead of
     * having to dig into each job individually).
     */
    @GetMapping("/applications-received")
    public ResponseEntity<List<JobApplicationResponse>> getApplicationsReceived(
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(jobService.getApplicationsReceivedByBusiness(userId));
    }

    /**
     * Job history for a specific worker — every job they were
     * ACCEPTED for that's currently IN_PROGRESS or COMPLETED, across
     * every business. Powers the business-side "Job history" button
     * on a worker's profile so the business can see what they've
     * worked on before deciding to hire them.
     *
     * Path: type = 'student' | 'other_user', id = the worker's UUID.
     */
    @GetMapping("/user/{type}/{id}/history")
    public ResponseEntity<List<JobResponse>> getUserJobHistory(
            @PathVariable String type,
            @PathVariable UUID id) {
        return ResponseEntity.ok(jobService.getUserJobHistory(id, type));
    }

    /**
     * List every JobRequest the calling business has sent, newest
     * first. Powers the "Sent requests" page so the business can see
     * which workers have a pending invite and who accepted / declined.
     * Calling as a non-business user returns an empty list (service
     * layer will just not find any matching rows).
     */
    @GetMapping("/my-sent-requests")
    public ResponseEntity<List<JobRequestResponse>> getMySentRequests(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        return ResponseEntity.ok(jobService.getMySentRequests(userId));
    }

    /**
     * List every JobRequest sent TO the calling worker, newest first.
     * Powers the worker-side "Incoming requests" page so they can
     * Accept / Decline a request without having to scroll the
     * notifications inbox.
     */
    @GetMapping("/my-incoming-requests")
    public ResponseEntity<List<JobRequestResponse>> getMyIncomingRequests(Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        return ResponseEntity.ok(jobService.getMyIncomingRequests(userId, userType));
    }

    @PutMapping("/job-requests/{id}/respond")
    public ResponseEntity<Void> respondToJobRequest(
            @PathVariable UUID id,
            @RequestBody java.util.Map<String, Boolean> body,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        // Defensive: missing key auto-unboxes to NPE. Treat anything that
        // isn't an explicit `true` as a decline.
        boolean accept = body != null && Boolean.TRUE.equals(body.get("accept"));
        jobService.respondToJobRequest(id, userId, userType, accept);
        return ResponseEntity.ok().build();
    }

    /**
     * Cancel a JobRequest that the calling business sent earlier. Powers
     * the "Remove request" toggle on the worker profile page — the
     * business taps Send → backend creates the request → the same
     * button morphs into "Remove request" which DELETEs through this
     * endpoint. Only PENDING requests can be cancelled; ACCEPTED ones
     * have already been materialised as an application and have to be
     * undone via the application flow instead.
     */
    @DeleteMapping("/job-requests/{id}")
    public ResponseEntity<Void> cancelJobRequest(
            @PathVariable UUID id,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        jobService.cancelJobRequest(id, userId);
        return ResponseEntity.noContent().build();
    }
}
