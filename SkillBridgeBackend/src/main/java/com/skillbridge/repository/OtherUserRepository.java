package com.skillbridge.repository;

import com.skillbridge.model.OtherUser;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface OtherUserRepository extends JpaRepository<OtherUser, UUID> {

    /** Fetch a non-student user account by email. */
    Optional<OtherUser> findByEmail(String email);

    /** Fast existence probe — SELECT 1 against the unique index on email. */
    boolean existsByEmail(String email);

    /** Return all other users in a given city. */
    List<OtherUser> findAllByCity(String city);

    /** Return all active other users. */
    List<OtherUser> findAllByIsActiveTrue();
}
