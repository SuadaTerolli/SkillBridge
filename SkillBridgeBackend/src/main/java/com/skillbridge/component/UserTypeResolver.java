package com.skillbridge.component;

import com.skillbridge.repository.AdminRepository;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.StudentRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.UUID;

/**
 * Shared helper that determines which user type a given UUID belongs to.
 * Injected into StudentController, OtherUserController, NotificationController,
 * and any other class that needs to know the caller's user type from their UUID.
 *
 * TODO (Copilot): Implement resolveUserType(UUID userId):
 *   1. if userId is null → return null (guest, not logged in)
 *   2. if studentRepository.existsById(userId) → return "student"
 *   3. if otherUserRepository.existsById(userId) → return "other_user"
 *   4. if businessRepository.existsById(userId) → return "business"
 *   5. if adminRepository.existsById(userId) → return "admin"
 *   6. return null (UUID is valid JWT but no profile created yet — edge case during registration)
 *
 * Performance note: in most requests only 1-2 DB lookups will be needed
 * since the vast majority of callers are students or businesses.
 * If performance becomes a concern later, add a cache (e.g. Caffeine).
 */
@Component
@RequiredArgsConstructor
public class UserTypeResolver {

    private final StudentRepository studentRepository;
    private final OtherUserRepository otherUserRepository;
    private final BusinessRepository businessRepository;
    private final AdminRepository adminRepository;

    public String resolveUserType(UUID userId) {
        if (userId == null) {
            return null;
        }
        if (studentRepository.existsById(userId)) {
            return "student";
        }
        if (otherUserRepository.existsById(userId)) {
            return "other_user";
        }
        if (businessRepository.existsById(userId)) {
            return "business";
        }
        if (adminRepository.existsById(userId)) {
            return "admin";
        }
        return null;
    }
}
