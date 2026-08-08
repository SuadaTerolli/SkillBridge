package com.skillbridge.repository;

import com.skillbridge.model.JobSkill;
import com.skillbridge.model.JobSkillId;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Repository
public interface JobSkillRepository extends JpaRepository<JobSkill, JobSkillId> {

    /** Return all skill rows for a given job. */
    List<JobSkill> findAllByIdJobId(UUID jobId);

    /** Batch variant — return every JobSkill row for the listed job ids.
     *  Used by list-view endpoints so we don't N+1 per-job. */
    List<JobSkill> findAllByIdJobIdIn(java.util.Collection<UUID> jobIds);

    /** Delete all skill rows for a given job. */
    @Modifying
    @Transactional
    @Query("DELETE FROM JobSkill js WHERE js.id.jobId = :jobId")
    void deleteAllByIdJobId(@Param("jobId") UUID jobId);
}
