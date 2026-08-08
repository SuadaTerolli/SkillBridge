package com.skillbridge.service.impl;

import org.springframework.stereotype.Service;
import lombok.RequiredArgsConstructor;
import com.skillbridge.service.AdminService;
import com.skillbridge.repository.AdminRepository;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.repository.JobRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.PaymentRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.repository.SubscriptionRepository;
import com.skillbridge.dto.request.AddAdminRequest;
import com.skillbridge.dto.request.UpdateMyAdminProfileRequest;
import com.skillbridge.dto.request.UpdatePermissionsRequest;
import com.skillbridge.dto.response.AdminResponse;
import com.skillbridge.dto.response.StatisticsResponse;
import com.skillbridge.model.Admin;
import com.skillbridge.model.AdminPermission;
import com.skillbridge.service.SupabaseAdminService;
import com.skillbridge.exception.BadRequestException;
import com.skillbridge.model.Business;
import com.skillbridge.model.OtherUser;
import com.skillbridge.model.PlanType;
import com.skillbridge.model.Student;
import com.skillbridge.model.Subscription;
import com.skillbridge.model.SubscriptionStatus;
import com.skillbridge.exception.ConflictException;
import com.skillbridge.exception.ForbiddenException;
import com.skillbridge.exception.NotFoundException;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class AdminServiceImpl implements AdminService {

    private final AdminRepository adminRepository;
    private final StudentRepository studentRepository;
    private final OtherUserRepository otherUserRepository;
    private final BusinessRepository businessRepository;
    private final PaymentRepository paymentRepository;
    private final SubscriptionRepository subscriptionRepository;
    private final JobRepository jobRepository;
    private final SupabaseAdminService supabaseAdminService;
    // Used by removeAdmin() to fully delete an admin's row + their
    // admin_permissions + their Supabase auth.users entry in one
    // cascading transaction. The previous "set isActive=false" route
    // left the row visible in the admins list, which the user said
    // felt like the removal hadn't worked.
    private final com.skillbridge.service.UserDeletionService userDeletionService;

    @Override
    public Admin requirePermission(UUID adminId, String permission) {
        Admin admin = adminRepository.findById(adminId)
            .orElseThrow(() -> new ForbiddenException("Admin not found"));
        if (!admin.getIsActive()) {
            throw new ForbiddenException("Admin account is inactive");
        }
        AdminPermission required = AdminPermission.valueOf(permission);
        if (!admin.getPermissions().contains(required)) {
            throw new ForbiddenException("You do not have permission: " + permission);
        }
        return admin;
    }

    /**
     * Build an AdminResponse and populate addedByEmail by looking up the
     * adder admin's row. Super admins (addedBy == null) leave addedByEmail
     * null — the frontend shows them as "Super Admin" instead.
     */
    private AdminResponse enrichedResponse(Admin admin) {
        AdminResponse response = AdminResponse.fromEntity(admin);
        if (admin.getAddedBy() != null) {
            adminRepository.findById(admin.getAddedBy())
                .ifPresent(adder -> response.setAddedByEmail(adder.getEmail()));
        }
        return response;
    }

    @Override
    public AdminResponse getMe(UUID adminId) {
        // No permission check — every authenticated admin can read their own
        // permission set so the frontend layout can gate UI elements. Inactive
        // admins still get a response; the caller can use isActive to decide
        // what to render.
        Admin admin = adminRepository.findById(adminId)
            .orElseThrow(() -> new NotFoundException("Admin not found"));
        return enrichedResponse(admin);
    }

    @Override
    public List<AdminResponse> listAllAdmins(UUID requesterId) {
        requirePermission(requesterId, "MANAGE_ADMIN_PERMISSIONS");
        return adminRepository.findAll().stream()
            .map(this::enrichedResponse)
            .toList();
    }

    @Override
    public AdminResponse getAdminDetail(UUID requesterId, UUID targetAdminId) {
        requirePermission(requesterId, "MANAGE_ADMIN_PERMISSIONS");
        Admin admin = adminRepository.findById(targetAdminId)
            .orElseThrow(() -> new NotFoundException("Admin not found"));
        return enrichedResponse(admin);
    }

    @Override
    public AdminResponse addAdmin(UUID requesterId, AddAdminRequest request) {
        requirePermission(requesterId, "ADD_ADMINS");
        if (adminRepository.findByEmail(request.getEmail()).isPresent()) {
            throw new ConflictException("An admin with this email already exists");
        }
        List<AdminPermission> permissions = request.getPermissions().stream()
            .map(AdminPermission::valueOf)
            .collect(Collectors.toList());

        // ── Resolve the Supabase auth.users UUID ────────────────────────
        // Priority order:
        //   1. Caller supplied a userId explicitly → use it.
        //   2. An auth user already exists for the email → re-use that UUID
        //      (we don't want to create a second auth row for the same email
        //      because Supabase enforces a unique-email constraint).
        //   3. Caller supplied a password → create a fresh auth user with
        //      email + password, take the new UUID.
        //   4. None of the above → reject; we can't create an admin row
        //      without an auth.users row to key it to.
        UUID authUserId = request.getUserId();
        if (authUserId == null) {
            UUID existing = supabaseAdminService.findAuthUserIdByEmail(request.getEmail());
            if (existing != null) {
                authUserId = existing;
            } else if (request.getPassword() != null && !request.getPassword().isBlank()) {
                java.util.Map<String, Object> metadata = new java.util.HashMap<>();
                metadata.put("user_type", "admin");
                metadata.put("first_name", request.getFirstName());
                metadata.put("last_name", request.getLastName());
                authUserId = supabaseAdminService.createAuthUser(
                    request.getEmail(), request.getPassword(), metadata);
            } else {
                throw new BadRequestException(
                    "Either userId or password is required to create an admin"
                );
            }
        }
        if (authUserId == null) {
            throw new BadRequestException("Could not resolve an auth user for the admin");
        }

        Admin admin = Admin.builder()
            .id(authUserId)
            .email(request.getEmail())
            .firstName(request.getFirstName())
            .lastName(request.getLastName())
            .phone(request.getPhone())
            .avatarUrl(request.getAvatarUrl())
            .addedBy(requesterId)
            .isActive(true)
            .permissions(permissions)
            .build();
        admin = adminRepository.save(admin);
        return AdminResponse.fromEntity(admin);
    }

    @Override
    public AdminResponse updateMyProfile(UUID adminId, UpdateMyAdminProfileRequest request) {
        // No permission check — every admin can edit their own profile bits.
        Admin admin = adminRepository.findById(adminId)
            .orElseThrow(() -> new NotFoundException("Admin not found"));

        // Only overwrite fields the caller actually filled in. Blank string
        // == "not provided" so the form can leave fields untouched without
        // wiping them server-side.
        if (request.getEmail() != null && !request.getEmail().isBlank()) {
            admin.setEmail(request.getEmail().trim());
        }
        if (request.getFirstName() != null && !request.getFirstName().isBlank()) {
            admin.setFirstName(request.getFirstName().trim());
        }
        if (request.getLastName() != null && !request.getLastName().isBlank()) {
            admin.setLastName(request.getLastName().trim());
        }
        if (request.getPhone() != null) {
            // Phone is allowed to be cleared by sending an empty string.
            admin.setPhone(request.getPhone().isBlank() ? null : request.getPhone().trim());
        }
        if (request.getAvatarUrl() != null) {
            admin.setAvatarUrl(request.getAvatarUrl().isBlank() ? null : request.getAvatarUrl().trim());
        }

        admin = adminRepository.save(admin);
        return AdminResponse.fromEntity(admin);
    }

    @Override
    public AdminResponse updatePermissions(UUID requesterId, UUID targetAdminId, UpdatePermissionsRequest request) {
        requirePermission(requesterId, "MANAGE_ADMIN_PERMISSIONS");
        if (requesterId.equals(targetAdminId)) {
            throw new ForbiddenException("You cannot modify your own permissions");
        }
        Admin target = adminRepository.findById(targetAdminId)
            .orElseThrow(() -> new NotFoundException("Admin not found"));
        // Super admins (seed admins with addedBy == null, OR admins who hold
        // every permission) are immutable — their permission grant cannot be
        // changed by any other admin. Mirror the rule the frontend enforces
        // so the backend is authoritative even if the UI is bypassed.
        if (isSuperAdmin(target)) {
            throw new ForbiddenException("Super admin permissions cannot be modified");
        }
        List<AdminPermission> permissions = request.getPermissions().stream()
            .map(AdminPermission::valueOf)
            .collect(Collectors.toList());
        target.setPermissions(permissions);
        target = adminRepository.save(target);
        return AdminResponse.fromEntity(target);
    }

    @Override
    public void removeAdmin(UUID requesterId, UUID targetAdminId) {
        requirePermission(requesterId, "REMOVE_ADMINS");
        if (requesterId.equals(targetAdminId)) {
            throw new ForbiddenException("You cannot remove yourself");
        }
        Admin target = adminRepository.findById(targetAdminId)
            .orElseThrow(() -> new NotFoundException("Admin not found"));
        // Super admins are also undeleteable. Same definition as
        // updatePermissions above. Keeps the platform from being locked out.
        if (isSuperAdmin(target)) {
            throw new ForbiddenException("Super admins cannot be removed");
        }
        // Full deletion — admin disappears from the table, their
        // admin_permissions are dropped, and their Supabase auth.users
        // row goes too. The user explicitly asked for this: an "inactive
        // but still listed" admin felt like the removal hadn't worked.
        // UserDeletionService handles every side-table + auth.users in
        // one @Transactional cascade, so a flaky SMTP / Supabase call
        // can't leave the platform half-deleted.
        userDeletionService.deleteUser(targetAdminId, com.skillbridge.model.UserType.ADMIN);
    }

    /**
     * "Super admin" definition shared by updatePermissions + removeAdmin:
     *   • addedBy is null (seeded super admin), OR
     *   • the admin holds every value in the AdminPermission enum.
     * Mirrors the rule in AdminResponse.fromEntity so the frontend chip
     * and the backend guard always agree.
     */
    private static boolean isSuperAdmin(Admin admin) {
        if (admin.getAddedBy() == null) return true;
        List<AdminPermission> perms = admin.getPermissions();
        return perms != null && perms.size() >= AdminPermission.values().length;
    }

    @Override
    public StatisticsResponse getStatistics(UUID requesterId) {
        requirePermission(requesterId, "VIEW_STATISTICS");

        long totalStudents   = studentRepository.count();
        long totalOtherUsers = otherUserRepository.count();
        long totalBusinesses = businessRepository.count();
        long pendingApprovals = studentRepository.countByApprovalStatus(com.skillbridge.model.ApprovalStatus.PENDING);
        long activeJobs    = jobRepository.countByStatus(com.skillbridge.model.JobStatus.OPEN);
        long completedJobs = jobRepository.countByStatus(com.skillbridge.model.JobStatus.COMPLETED);

        // Revenue — sum all months from the native query
        List<Object[]> revRows = paymentRepository.findMonthlyRevenue();
        BigDecimal totalRevenue = revRows.stream()
            .map(row -> (BigDecimal) row[2])
            .reduce(BigDecimal.ZERO, BigDecimal::add);

        // Subscription counts by plan type
        List<Subscription> allSubs = subscriptionRepository.findAll();
        long monthlySubscriptions = allSubs.stream()
            .filter(s -> s.getStatus() == SubscriptionStatus.ACTIVE && s.getPlanType() == PlanType.MONTHLY)
            .count();
        long annualSubscriptions = allSubs.stream()
            .filter(s -> s.getStatus() == SubscriptionStatus.ACTIVE && s.getPlanType() == PlanType.ANNUAL)
            .count();

        // Build the last 12 calendar months as "yyyy-MM" strings
        DateTimeFormatter fmt = DateTimeFormatter.ofPattern("yyyy-MM");
        OffsetDateTime now = OffsetDateTime.now();
        List<String> last12Months = new ArrayList<>();
        for (int i = 11; i >= 0; i--) {
            last12Months.add(now.minusMonths(i).format(fmt));
        }

        // Revenue history per month
        Map<String, BigDecimal> revenueByMonth = revRows.stream()
            .collect(Collectors.toMap(
                row -> String.format("%04d-%02d",
                    ((Number) row[0]).intValue(),
                    ((Number) row[1]).intValue()),
                row -> (BigDecimal) row[2]
            ));
        List<StatisticsResponse.MonthlyRevenue> revenueHistory = last12Months.stream()
            .map(m -> StatisticsResponse.MonthlyRevenue.builder()
                .month(m)
                .totalAmount(revenueByMonth.getOrDefault(m, BigDecimal.ZERO))
                .build())
            .toList();

        // User growth per month — group each entity type by createdAt month
        List<Student>   students   = studentRepository.findAll();
        List<OtherUser> otherUsers = otherUserRepository.findAll();
        List<Business>  businesses = businessRepository.findAll();

        Map<String, Long> studentsByMonth = students.stream()
            .filter(s -> s.getCreatedAt() != null)
            .collect(Collectors.groupingBy(s -> s.getCreatedAt().format(fmt), Collectors.counting()));
        Map<String, Long> otherUsersByMonth = otherUsers.stream()
            .filter(u -> u.getCreatedAt() != null)
            .collect(Collectors.groupingBy(u -> u.getCreatedAt().format(fmt), Collectors.counting()));
        Map<String, Long> businessesByMonth = businesses.stream()
            .filter(b -> b.getCreatedAt() != null)
            .collect(Collectors.groupingBy(b -> b.getCreatedAt().format(fmt), Collectors.counting()));

        List<StatisticsResponse.MonthlyStats> userGrowth = last12Months.stream()
            .map(m -> StatisticsResponse.MonthlyStats.builder()
                .month(m)
                .students(studentsByMonth.getOrDefault(m, 0L))
                .otherUsers(otherUsersByMonth.getOrDefault(m, 0L))
                .businesses(businessesByMonth.getOrDefault(m, 0L))
                .build())
            .toList();

        // Revenue collected in the current calendar month. The revRows
        // bucket already has year + month columns from the native query,
        // so pull out the row matching today and use that bucket's total.
        // Zero when no payments yet this month.
        String currentMonthKey = now.format(fmt);
        BigDecimal revenueThisMonth = revenueByMonth.getOrDefault(
            currentMonthKey, BigDecimal.ZERO);

        return StatisticsResponse.builder()
            .totalStudents(totalStudents)
            .totalOtherUsers(totalOtherUsers)
            .totalBusinesses(totalBusinesses)
            .pendingApprovals(pendingApprovals)
            .activeJobs(activeJobs)
            .completedJobs(completedJobs)
            .totalRevenue(totalRevenue)
            .revenueThisMonth(revenueThisMonth)
            .monthlySubscriptions(monthlySubscriptions)
            .annualSubscriptions(annualSubscriptions)
            .revenueHistory(revenueHistory)
            .userGrowth(userGrowth)
            .build();
    }
}
