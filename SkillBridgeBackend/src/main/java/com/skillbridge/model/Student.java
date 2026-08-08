package com.skillbridge.model;
 
import jakarta.persistence.*;
import lombok.*;
 
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;
 
/**
 * JPA Entity for the "students" table.
 *
 * Maps to the students table in Supabase PostgreSQL.
 * One student = one Supabase auth.users row. The id field is the same UUID
 * as auth.users.id (set by the frontend after sign-up, never auto-generated here).
 *
 * Hibernate with ddl-auto=update will create/update this table automatically on startup.
 *
 * IMPORTANT FIELDS:
 *   - id: UUID — must equal the Supabase auth user ID (set by frontend POST request)
 *   - email: student's university email = their login email
 *   - authProvider: 'email' or 'google' — used to show/hide Forgot Password option
 *   - approvalStatus: 'pending' -> 'approved' or 'rejected' (admin sets this)
 *   - approvedBy: UUID of the admin who approved/rejected (FK to admins.id)
 *   - accountExpiresAt: set by admin at approval — when student finishes studies
 *   - isActive: false if suspended or deleted by admin
 */

@Entity
@Table(name = "students")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Student {
 
    /** Primary key. Equals Supabase auth.users.id. */
    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;
 
    /** University email = login email. Unique across all students. */
    @Column(name = "email", nullable = false, unique = true, length = 255)
    private String email;
 
    /** How the student signed up: 'email' or 'google'. */
    @Enumerated(EnumType.STRING)
    @Column(name = "auth_provider", nullable = false)
    private AuthProvider authProvider;
 
    @Column(name = "first_name", nullable = false, length = 100)
    private String firstName;
 
    @Column(name = "last_name", nullable = false, length = 100)
    private String lastName;
 
    @Column(name = "phone", length = 20)
    private String phone;
 
    /** URL to profile photo stored in Supabase Storage. */
    @Column(name = "avatar_url")
    private String avatarUrl;
 
    @Column(name = "date_of_birth")
    private LocalDate dateOfBirth;
 
    /** Values: 'male', 'female', 'other', 'prefer_not_to_say' */
    @Enumerated(EnumType.STRING)
    @Column(name = "gender", length = 20)
    private Gender gender;
 
    @Column(name = "city", length = 100)
    private String city;

    @Column(name = "country", length = 100)
    private String country;

    @Column(name = "address")
    private String address;

    @Column(name = "postal_code", length = 20)
    private String postalCode;
 
    @Column(name = "bio")
    private String bio;
 
    /** Name of the university. Required. */
    @Column(name = "university_name", nullable = false, length = 255)
    private String universityName;
 
    /** URL to uploaded student card photo in Supabase Storage. Required before admin approval. */
    @Column(name = "student_card_url")
    private String studentCardUrl;

    @Column(name = "field_of_study", length = 200)
    private String fieldOfStudy;

    /** Degree level: bachelor, master, phd, associate. Optional at sign-up. */
    @Enumerated(EnumType.STRING)
    @Column(name = "degree_level")
    private DegreeLevel degreeLevel;

    @Column(name = "enrollment_year")
    private Short enrollmentYear;
 
    /** Expected graduation year. Used to set accountExpiresAt at approval. */
    @Column(name = "graduation_year")
    private Short graduationYear;
 
    /** URL to uploaded CV/resume file in Supabase Storage. */
    @Column(name = "cv_url")
    private String cvUrl;
 
    /**
     * Admin approval status. Values: 'pending', 'approved', 'rejected'.
     * Starts as 'pending'. Admin sets to 'approved' (sets accountExpiresAt) or 'rejected'.
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "approval_status")
    private ApprovalStatus approvalStatus; // nullable
 
    /** UUID of the admin who approved or rejected. FK to admins.id. */
    @Column(name = "approved_by")
    private UUID approvedBy;
 
    @Column(name = "approved_at")
    private OffsetDateTime approvedAt;
 
    /**
     * When this student account expires (set by admin at approval, usually end of graduation year).
     * When passed: student gets notification and must either re-verify or upgrade to paid account.
     */
    @Column(name = "account_expires_at")
    private OffsetDateTime accountExpiresAt;
 
    /** False if admin suspends or deletes the account. */
    @Column(name = "is_active", nullable = false)
    private Boolean isActive;
 
    @Column(name = "last_login_at")
    private OffsetDateTime lastLoginAt;
 
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;
 
    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        OffsetDateTime now = OffsetDateTime.now();
        createdAt = now;
        updatedAt = now;

        if (approvalStatus == null) {
            approvalStatus = ApprovalStatus.PENDING;
        }

        if (authProvider == null) {
            authProvider = AuthProvider.EMAIL;
        }

        if (isActive == null) {
            isActive = true;
        }
    }
 
    @PreUpdate
    protected void onUpdate() {
        updatedAt = OffsetDateTime.now();
    }
}
