package com.skillbridge.repository;

import com.skillbridge.model.ProfileVisibility;
import com.skillbridge.model.UserType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface ProfileVisibilityRepository extends JpaRepository<ProfileVisibility, UUID> {

    /** Find privacy settings for a user by id and user type. */
    Optional<ProfileVisibility> findByUserIdAndUserType(UUID userId, UserType userType);
}
