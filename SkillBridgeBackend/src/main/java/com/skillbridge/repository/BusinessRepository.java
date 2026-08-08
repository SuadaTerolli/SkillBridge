package com.skillbridge.repository;

import com.skillbridge.model.Business;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface BusinessRepository extends JpaRepository<Business, UUID> {

    /** Fetch a business account by email. */
    Optional<Business> findByEmail(String email);

    /** Fast existence probe — SELECT 1 against the unique index on email. */
    boolean existsByEmail(String email);

    /** Return all active businesses. */
    List<Business> findAllByIsActiveTrue();

    /** Return businesses filtered by city. */
    List<Business> findAllByBusinessCity(String city);

    /** Return businesses filtered by industry. */
    List<Business> findAllByIndustry(String industry);

    /** Search businesses by partial business name, case-insensitive. */
    @Query("SELECT b FROM Business b WHERE LOWER(b.businessName) LIKE LOWER(CONCAT('%', :query, '%'))")
    List<Business> searchByBusinessName(String query);
}
