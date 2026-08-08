package com.skillbridge.model;

import com.skillbridge.util.SensitiveStringConverter;
import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * "Parking lot" for an in-progress signup BEFORE we commit it anywhere.
 *
 * The user fills the registration form → backend stashes it here → sends a
 * confirmation email with a token → user clicks → backend marks
 * {@code emailConfirmed = true} → user pays via PayPal (or for students, an
 * admin approves) → ONLY THEN we create the Supabase auth.users entry AND
 * the matching {@code students}/{@code businesses}/{@code other_users} row,
 * and this row is deleted.
 *
 * Until that final step, the user does NOT exist in Supabase Auth and does
 * NOT exist in any of our profile tables. They cannot sign in.
 *
 * <p>The password is stored in plain text on purpose so we can hand it to
 * Supabase Admin API later. The row is short-lived (24h max via expiresAt)
 * and gets deleted as soon as the account is created. Production deployments
 * should put encryption at rest on this column or move to a generated
 * temporary password + forced reset on first login.
 */
@Entity
@Table(name = "pending_signups",
       indexes = {
           @Index(name = "ix_pending_signups_token", columnList = "token", unique = true),
           @Index(name = "ix_pending_signups_email_type", columnList = "email,user_type")
       })
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class PendingSignup {

    /** Internal primary key (NOT the Supabase auth.users id — that doesn't exist yet). */
    @Id
    @GeneratedValue
    @Column(name = "id", updatable = false, nullable = false)
    private UUID id;

    /** Random token sent in the confirmation email — must be unique. */
    @Column(name = "token", nullable = false, unique = true, length = 64)
    private String token;

    /** Email the user typed (no +student/+business alias). */
    @Column(name = "email", nullable = false, length = 255)
    private String email;

    /** STUDENT, BUSINESS, or OTHER_USER. */
    @Enumerated(EnumType.STRING)
    @Column(name = "user_type", nullable = false, length = 20)
    private UserType userType;

    /**
     * Password the user picked at signup. Held only until the account is
     * created in Supabase Auth (then the whole row is deleted).
     *
     * <p>Encrypted at rest with AES-GCM via {@link SensitiveStringConverter}
     * so the column shows opaque ciphertext (e.g. {@code enc1:eW9N…}) in the
     * database. Decrypted automatically when the entity is loaded so the
     * service code that hands it to Supabase Admin API doesn't need to know
     * encryption is happening. The encryption key comes from
     * {@code app.security.encryption-key} (env: {@code APP_SECURITY_ENCRYPTION_KEY}).
     *
     * <p>Length raised to 1024 to fit base64-encoded ciphertext + IV + auth tag.
     */
    @Convert(converter = SensitiveStringConverter.class)
    @Column(name = "password", nullable = false, length = 1024)
    private String password;

    /**
     * Full registration form serialised as JSON — first/last name, address,
     * universityName, businessName, etc. Used to populate the profile row
     * once the auth.users entry is created.
     */
    @Lob
    @Column(name = "registration_json", nullable = false, columnDefinition = "TEXT")
    private String registrationJson;

    /** Set true once the user clicks the confirmation link. */
    @Column(name = "email_confirmed", nullable = false)
    private Boolean emailConfirmed;

    /** Plan the user picked before going to PayPal (MONTHLY / ANNUAL). Null until selected. */
    @Column(name = "plan_type", length = 20)
    private String planType;

    /** PayPal payment id returned from create-order, used to verify on confirm. */
    @Column(name = "paypal_order_id", length = 100)
    private String paypalOrderId;

    /** Set true once PayPal has confirmed payment (mirrors the materialised row). */
    @Column(name = "payment_verified", nullable = false)
    private Boolean paymentVerified;

    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    /** Drop after this — protects against forgotten signups holding a password forever. */
    @Column(name = "expires_at", nullable = false)
    private OffsetDateTime expiresAt;

    @PrePersist
    protected void onCreate() {
        if (createdAt == null) createdAt = OffsetDateTime.now();
        if (expiresAt == null) expiresAt = createdAt.plusHours(24);
        if (emailConfirmed == null) emailConfirmed = false;
        if (paymentVerified == null) paymentVerified = false;
    }
}
