package com.skillbridge.repository;

import com.skillbridge.model.Skill;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface SkillRepository extends JpaRepository<Skill, Integer> {

    /** Return all skills sorted alphabetically. */
    List<Skill> findAllByOrderByNameAsc();

    /** Find a skill by name case-insensitively. */
    Optional<Skill> findByNameIgnoreCase(String name);

    /** Search skills by partial name match. */
    @Query("SELECT s FROM Skill s WHERE LOWER(s.name) LIKE LOWER(CONCAT('%', :query, '%')) ORDER BY s.name")
    List<Skill> searchByName(String query);
}
