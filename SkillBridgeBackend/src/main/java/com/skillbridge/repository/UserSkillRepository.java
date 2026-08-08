package com.skillbridge.repository;

import com.skillbridge.model.UserSkill;
import com.skillbridge.model.UserSkillId;
import com.skillbridge.model.UserType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Repository
public interface UserSkillRepository extends JpaRepository<UserSkill, UserSkillId> {

    /** Returns all skills tied to a specific user. */
    @Query("SELECT us FROM UserSkill us WHERE us.id.userId = :userId AND us.userType = :userType")
    List<UserSkill> findAllByUserIdAndUserType(@Param("userId") UUID userId,
                                               @Param("userType") UserType userType);

    /** Checks if a user already has a specific skill. */
    @Query("SELECT CASE WHEN COUNT(us) > 0 THEN true ELSE false END " +
            "FROM UserSkill us WHERE us.id.userId = :userId AND us.userType = :userType AND us.id.skillId = :skillId")
    boolean existsByUserIdAndUserTypeAndSkillId(@Param("userId") UUID userId,
                                                @Param("userType") UserType userType,
                                                @Param("skillId") Integer skillId);

    /** Deletes a specific skill from a user. */
    @Modifying
    @Transactional
    @Query("DELETE FROM UserSkill us WHERE us.id.userId = :userId AND us.userType = :userType AND us.id.skillId = :skillId")
    void deleteByUserIdAndUserTypeAndSkillId(@Param("userId") UUID userId,
                                             @Param("userType") UserType userType,
                                             @Param("skillId") Integer skillId);
}
