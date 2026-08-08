package com.skillbridge.service;

import com.skillbridge.model.Business;
import com.skillbridge.model.OtherUser;
import com.skillbridge.model.Student;

import java.util.UUID;

/**
 * Materialises rows in the proper profile tables from registration data
 * stashed in <code>auth.users.user_metadata</code> by /api/auth/finalize.
 *
 * <p>Students stay in metadata until an admin approves them; businesses and
 * other_users stay in metadata until payment succeeds. This service is the
 * single place that converts that metadata into a real DB row.
 */
public interface PendingRegistrationService {

    /**
     * Reads <code>user_metadata.registration</code> for the given user, builds
     * a Student row in <em>PENDING</em> state, persists it, and clears the
     * pending markers in the metadata. Used by AdminService when approving.
     *
     * @return the freshly persisted Student
     * @throws com.skillbridge.exception.NotFoundException if no metadata exists
     */
    Student materialiseStudent(UUID userId);

    /**
     * Same as {@link #materialiseStudent} but for Business. Created with
     * <code>isActive = false</code> — caller (PaymentService) flips it to
     * true after payment confirmation.
     */
    Business materialiseBusiness(UUID userId);

    /**
     * Same as {@link #materialiseStudent} but for OtherUser.
     */
    OtherUser materialiseOtherUser(UUID userId);
}
