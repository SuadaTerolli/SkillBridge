package com.skillbridge.repository;

import com.skillbridge.model.JobRequest;
import com.skillbridge.model.RequestStatus;
import com.skillbridge.model.UserType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface JobRequestRepository extends JpaRepository<JobRequest, UUID> {

    /**
     * Return all requests received by a specific worker. The userType
     * parameter is the actual {@link UserType} enum (STUDENT or
     * OTHER_USER) — the prior `String userType` overload would have
     * worked at runtime via Hibernate's type-binding, but matching the
     * entity field's declared type is safer and removes a class of
     * silent conversion bugs.
     */
    List<JobRequest> findAllByRequestedUserIdAndRequestedUserType(UUID userId, UserType userType);

    /** Return all requests sent by a specific business, newest first. */
    List<JobRequest> findAllByBusinessIdOrderByRequestedAtDesc(UUID businessId);

    /** Same as above but for the worker side (incoming-requests page). */
    List<JobRequest> findAllByRequestedUserIdAndRequestedUserTypeOrderByRequestedAtDesc(
        UUID userId, UserType userType);

    /** Find a pending or processed request for a job and requested user. */
    Optional<JobRequest> findByJobIdAndRequestedUserId(UUID jobId, UUID userId);

    /**
     * All requests on a given job in a given state. Used when a job is
     * "taken" (an applicant is accepted OR an invitee accepts) — the
     * service cancels every other PENDING request so the previously
     * invited workers don't keep seeing the invite, and gets a list to
     * notify.
     */
    List<JobRequest> findAllByJobIdAndStatus(UUID jobId, RequestStatus status);

    /**
     * All requests on a given job regardless of status. Used by the
     * delete-job flow which needs to clear every row pointing at the
     * job before the job itself can be removed (the schema's FK on
     * job_requests.job_id is NOT NULL with no cascade).
     */
    List<JobRequest> findAllByJobId(UUID jobId);
}
