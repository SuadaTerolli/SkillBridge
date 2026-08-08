package com.skillbridge.service;

import com.skillbridge.dto.request.PostJobRequest;
import com.skillbridge.dto.request.UpdateJobStatusRequest;
import com.skillbridge.dto.response.JobApplicationResponse;
import com.skillbridge.dto.response.JobDetailResponse;
import com.skillbridge.dto.response.JobResponse;

import java.util.List;
import java.util.UUID;

/**
 * Service for job posting, applications, and requests.
 *
 * SkillRepository, JobApplicationRepository, JobRequestRepository,
 * BusinessRepository, NotificationService, AdminService.
 *
 * listPublicJobs(String city, String wageType, String businessName, List<Integer> skillIds):
 *   - Return all jobs with status='open' and deadline >= today
 *   - Apply filters if provided
 *   - Return List<JobResponse>
 *
 * getJobDetail(UUID jobId, UUID requesterId, String requesterType):
 *   - Fetch job → 404
 *   - If requester is the business owner → include applicantCount
 *   - If requester is a user → include their application status
 *   - Return JobDetailResponse
 *
 * postJob(UUID businessId, PostJobRequest request):
 *   - Verify business exists and isActive = true → 403 if inactive
 *   - Create Job entity, save
 *   - For each skillId in request: create JobSkill with isRequired based on requiredSkillIds
 *   - Return JobResponse
 *
 * updateJobStatus(UUID jobId, UUID businessId, UpdateJobStatusRequest request):
 *   - Fetch job → 404
 *   - Verify businessId matches job.business.id → 403
 *   - Validate status transition (e.g. cannot go from completed to open)
 *   - If status = 'completed': set assignedUserId, assignedUserType, completedAt
 *   - Save and send notifications:
 *       * 'job_completed' to the assigned worker
 *
 * applyToJob(UUID jobId, UUID applicantId, String applicantType):
 *   - Fetch job → 404, check status = 'open' → 400 if not
 *   - Check no existing application → 409 if exists
 *   - Create JobApplication with status = 'pending'
 *   - Send 'job_application_received' notification to business
 *   - Return JobApplicationResponse
 *
 * acceptApplication(UUID jobId, UUID applicationId, UUID businessId):
 *   - Verify business owns this job → 403
 *   - Set this application status = 'accepted', respondedAt = now
 *   - Set ALL OTHER pending applications for this job to 'rejected'
 *   - Send 'job_application_accepted' notification to accepted applicant
 *   - Send 'job_application_rejected' notification to all rejected applicants
 *   - Return JobApplicationResponse
 *
 * rejectApplication(UUID jobId, UUID applicationId, UUID businessId):
 *   - Verify business owns this job → 403
 *   - Set status = 'rejected', respondedAt = now
 *   - Send 'job_application_rejected' notification to applicant
 *
 * sendJobRequest(UUID jobId, UUID businessId, UUID targetUserId, String targetUserType):
 *   - Verify business owns this job → 403
 *   - Check no existing request → 409
 *   - Create JobRequest with status = 'pending'
 *   - Send 'job_request_received' notification to target user
 *
 * respondToJobRequest(UUID requestId, UUID userId, String userType, boolean accept):
 *   - Fetch JobRequest → 404
 *   - Verify requestedUserId = userId → 403
 *   - Set status = 'accepted' or 'rejected', respondedAt = now
 *   - If accepted: send 'job_request_accepted' notification to business
 *   - If rejected: send 'job_request_rejected' notification to business
 *
 * getApplicationsForJob(UUID jobId, UUID businessId):
 *   - Verify business owns job → 403
 *   - Return List<JobApplicationResponse> with applicant info
 *
 * getMyApplications(UUID userId, String userType):
 *   - Return all applications by this user
 *   - Return List<JobApplicationResponse>
 *
 * getMyJobs(UUID businessId):
 *   - Return all jobs posted by this business
 *   - Return List<JobResponse>
 */

public interface JobService {
    List<JobResponse> listPublicJobs(
        String city, String wageType, String businessName,
        List<Integer> skillIds, UUID businessId);

    /**
     * Job-history view for a single worker — every job they were
     * ACCEPTED for that is currently IN_PROGRESS or COMPLETED, across
     * every business. Used by the business-side "Job history" button
     * on a worker's profile so the business can see what they've
     * worked on before deciding to hire them.
     */
    List<JobResponse> getUserJobHistory(UUID userId, String userType);
    JobDetailResponse getJobDetail(UUID jobId, UUID requesterId, String requesterType);
    JobResponse postJob(UUID businessId, PostJobRequest request);
    JobResponse updateJob(UUID jobId, UUID businessId, PostJobRequest request);
    void deleteJob(UUID jobId, UUID businessId);
    JobResponse updateJobStatus(UUID jobId, UUID businessId, UpdateJobStatusRequest request);
    JobApplicationResponse applyToJob(UUID jobId, UUID applicantId, String applicantType);
    JobApplicationResponse acceptApplication(UUID jobId, UUID applicationId, UUID businessId);
    void rejectApplication(UUID jobId, UUID applicationId, UUID businessId);
    void sendJobRequest(UUID jobId, UUID businessId, UUID targetUserId, String targetUserType);
    void respondToJobRequest(UUID requestId, UUID userId, String userType, boolean accept);
    /**
     * Cancel a JobRequest that the calling business previously sent. Only
     * PENDING requests can be cancelled — ACCEPTED requests are now
     * applications and must be cancelled through the application flow.
     */
    void cancelJobRequest(UUID requestId, UUID businessId);
    List<JobApplicationResponse> getApplicationsForJob(UUID jobId, UUID businessId);
    List<JobApplicationResponse> getMyApplications(UUID userId, String userType);
    List<JobResponse> getMyJobs(UUID businessId);

    /**
     * Every application received across every job owned by the calling
     * business, newest first. Powers the business-side "Applications
     * received" page so a business can browse all incoming applications
     * in one place without clicking job by job.
     */
    List<JobApplicationResponse> getApplicationsReceivedByBusiness(UUID businessId);

    /**
     * Returns every JobRequest the given business has SENT, newest
     * first. Used by the business's "Sent requests" page so they can
     * see what's pending / accepted / declined.
     */
    List<com.skillbridge.dto.response.JobRequestResponse> getMySentRequests(UUID businessId);

    /**
     * Returns every JobRequest sent TO the given worker, newest first.
     * Used by the student / other_user "Incoming requests" page so the
     * worker has a dedicated list instead of having to dig through
     * notifications.
     */
    List<com.skillbridge.dto.response.JobRequestResponse> getMyIncomingRequests(UUID userId, String userType);
}
