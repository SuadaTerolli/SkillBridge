// app/admin/pending-approvals/[id].tsx
//
// Review page for a single pending student application. Mirrors the
// look and feel of /admin/users/[role]/[id] so the approval flow reads
// as part of the same family as the rest of the admin's user views:
//
//   • Top hero strip — avatar (if uploaded), name, university + email
//     subtitle, a single "Pending review" chip.
//   • Documents card immediately under the hero — Student Card and CV
//     as tappable DocTile pills, opened in the shared MediaViewer
//     instead of bouncing to a system browser.
//   • Grouped fact cards — Identity / Location / Education — using the
//     same chip-grid pattern as the user-detail page so the admin's
//     eye lands on the same info in the same place.
//   • Approve / Reject action cards at the bottom, plus the existing
//     confirmation modal.
//
// Internal ids (pendingSignupId, studentCardUrl, cvUrl as raw text) are
// deliberately hidden — the admin doesn't need to copy-paste a UUID
// out of this page; the URLs surface as tappable document tiles.

import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    useWindowDimensions,
    View,
} from 'react-native';
import MediaViewer, { MediaKind } from '@/components/MediaViewer';
import { useAdminPopup } from '@/components/AdminPopup';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { RequireAdminPermission } from '@/lib/adminAuth';
import {
  getCachedPendingApprovals,
  publishPendingApprovals,
} from '@/lib/notificationsBus';

const isWeb = Platform.OS === 'web';

/* ─── Types ──────────────────────────────────────────────────────────── */

type StudentDetail = {
  id: string;
  email: string;
  authProvider: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  avatarUrl?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  city: string;
  country: string;
  address: string;
  postalCode?: string | null;
  bio?: string | null;
  universityName: string;
  studentCardUrl?: string | null;
  fieldOfStudy: string;
  degreeLevel: string;
  enrollmentYear?: number | null;
  graduationYear?: number | null;
  cvUrl?: string | null;
  createdAt: string;
};

type ApprovalKind = 'NEW' | 'RENEWAL';

/* ─── Data ───────────────────────────────────────────────────────────── */

/**
 * Look up the pending student row by id. The pending-students endpoint
 * folds together NEW signups (rows from pending_signups) and RENEWAL rows
 * (existing students with approvalStatus=PENDING). We fetch the full list
 * and pick the matching id + kind. Cheap because pending lists are short.
 */
async function getStudentDetails(
  id: string,
  kind: ApprovalKind,
): Promise<StudentDetail | null> {
  const token = await getAccessToken();
  if (!token) return null;
  const res = await fetch(`${API_BASE_URL}/api/admin/pending-students`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const rows = await res.json();
  const found = (Array.isArray(rows) ? rows : []).find((r: any) => {
    const rowKind: ApprovalKind = r.kind === 'RENEWAL' ? 'RENEWAL' : 'NEW';
    if (rowKind !== kind) return false;
    const rowId =
      rowKind === 'RENEWAL'
        ? r.studentId ?? r.id
        : r.pendingSignupId ?? r.id;
    return rowId === id;
  });
  if (!found) return null;
  return {
    id: found.id ?? found.pendingSignupId,
    email: found.email ?? '',
    authProvider: found.authProvider ?? 'email',
    firstName: found.firstName ?? '',
    lastName: found.lastName ?? '',
    phone: found.phone ?? null,
    avatarUrl: found.avatarUrl ?? null,
    dateOfBirth: found.dateOfBirth ?? null,
    gender: found.gender ?? null,
    city: found.city ?? '',
    country: found.country ?? '',
    address: found.address ?? '',
    postalCode: found.postalCode ?? null,
    bio: found.bio ?? null,
    universityName: found.universityName ?? '',
    studentCardUrl: found.studentCardUrl ?? null,
    fieldOfStudy: found.fieldOfStudy ?? '',
    degreeLevel: found.degreeLevel ?? '',
    enrollmentYear: found.enrollmentYear ?? null,
    graduationYear: found.graduationYear ?? null,
    cvUrl: found.cvUrl ?? null,
    createdAt: found.createdAt ?? '',
  };
}

/**
 * Approve the pending student. Endpoint depends on which kind:
 *   • NEW signup — POST /api/admin/pending-students/{pendingSignupId}/approve
 *     Body includes accountExpiresAt + enrollment/graduation years so the
 *     backend can create the students row from scratch.
 *   • RENEWAL  — PUT /api/admin/students/{studentId}/approve
 *     The student row already exists, we just need to flip approvalStatus
 *     back to APPROVED and refresh accountExpiresAt.
 */
async function approveStudent(
  id: string,
  kind: ApprovalKind,
  enrollmentYear: string,
  graduationYear: string,
) {
  const token = await getAccessToken();
  if (!token) throw new Error('Not signed in');

  const yearNum = Number(graduationYear);
  const accountExpiresAt = `${yearNum}-12-31T23:59:59Z`;

  const url =
    kind === 'RENEWAL'
      ? `${API_BASE_URL}/api/admin/students/${id}/approve`
      : `${API_BASE_URL}/api/admin/pending-students/${id}/approve`;
  const method = kind === 'RENEWAL' ? 'PUT' : 'POST';

  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      enrollmentYear: Number(enrollmentYear),
      graduationYear: yearNum,
      accountExpiresAt,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Approve failed (${res.status})`);
  }
}

async function rejectStudent(id: string, kind: ApprovalKind, reason: string) {
  const token = await getAccessToken();
  if (!token) throw new Error('Not signed in');
  const url =
    kind === 'RENEWAL'
      ? `${API_BASE_URL}/api/admin/students/${id}/reject`
      : `${API_BASE_URL}/api/admin/pending-students/${id}/reject`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ reason }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Reject failed (${res.status})`);
  }
}

/* ─── Helpers ────────────────────────────────────────────────────────── */

const PINK = '#FF0A6C';

function formatScalar(value: any): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

function formatDate(value: any): string {
  if (value === null || value === undefined || value === '') return '—';
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return String(value);
  // dateOfBirth comes in as plain YYYY-MM-DD, render without time.
  const hasTime = String(value).includes('T') || String(value).includes(':');
  if (!hasTime) {
    return d.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function prettyAuthProvider(v?: string | null) {
  if (v === 'email') return 'Email & password';
  if (v === 'google') return 'Google';
  return formatScalar(v);
}

/* ─── Atomic components ──────────────────────────────────────────────── */

function FieldChip({
  label,
  value,
  full,
}: {
  label: string;
  value: string;
  /** Force the chip onto its own row instead of going 2-up on web. */
  full?: boolean;
}) {
  return (
    <View style={[styles.fieldChip, full ? styles.fieldChipFull : styles.fieldChipHalf]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue} numberOfLines={3}>
        {value}
      </Text>
    </View>
  );
}

function GroupCard({
  title,
  icon,
  children,
}: {
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.groupCard}>
      <View style={styles.groupHeader}>
        <View style={styles.groupIcon}>
          <Ionicons name={icon} size={16} color={PINK} />
        </View>
        <Text style={styles.groupTitle}>{title}</Text>
      </View>
      <View style={styles.groupGrid}>{children}</View>
    </View>
  );
}

function DocTile({
  label,
  icon,
  url,
  onOpen,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  url: string | null;
  onOpen?: (url: string) => void;
}) {
  if (url) {
    return (
      <Pressable
        style={({ pressed }) => [
          styles.docTile,
          styles.docTileActive,
          pressed && { opacity: 0.88 },
        ]}
        onPress={() => onOpen?.(url)}
        accessibilityLabel={`Open ${label}`}
      >
        <View style={styles.docTileIconActive}>
          <Ionicons name={icon} size={16} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={styles.docTileLabelActive}>{label}</Text>
          <Text style={styles.docTileSubActive} numberOfLines={1}>
            Tap to open
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
      </Pressable>
    );
  }
  return (
    <View style={[styles.docTile, styles.docTileEmpty]}>
      <View style={styles.docTileIconEmpty}>
        <Ionicons name={icon} size={16} color="#9CA3AF" />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={styles.docTileLabel}>{label}</Text>
        <Text style={styles.docTileSubEmpty}>Not provided</Text>
      </View>
    </View>
  );
}

/* ─── Screen ─────────────────────────────────────────────────────────── */

export default function ApprovalDetailScreen() {
  return (
    <RequireAdminPermission permission="APPROVE_STUDENTS">
      <ApprovalDetailContent />
    </RequireAdminPermission>
  );
}

function ApprovalDetailContent() {
  const { id, kind: kindParam } = useLocalSearchParams<{
    id: string;
    kind?: string;
  }>();
  const kind: ApprovalKind = kindParam === 'RENEWAL' ? 'RENEWAL' : 'NEW';

  const { width } = useWindowDimensions();
  // Two-column chip grid only on properly wide screens.
  const twoColumn = width >= 900;

  const [student, setStudent] = useState<StudentDetail | null>(null);
  const [loadingStudent, setLoadingStudent] = useState(true);

  const [enrollmentYear, setEnrollmentYear] = useState('');
  const [graduationYear, setGraduationYear] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');

  const [modalType, setModalType] = useState<'approve' | 'reject' | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // In-app media viewer state for the student card + CV.
  const [viewer, setViewer] = useState<{
    visible: boolean;
    url: string | null;
    kind: MediaKind;
    title?: string;
    downloadName?: string;
  }>({ visible: false, url: null, kind: 'image' });
  const closeViewer = () => setViewer((v) => ({ ...v, visible: false }));

  const popup = useAdminPopup();

  useEffect(() => {
    if (!id) return;
    const loadStudent = async () => {
      setLoadingStudent(true);
      const result = await getStudentDetails(id, kind);
      setStudent(result);
      // Seed the year fields from the pending row so the admin only
      // has to type if the student didn't fill them at signup.
      if (result?.enrollmentYear) setEnrollmentYear(String(result.enrollmentYear));
      if (result?.graduationYear) setGraduationYear(String(result.graduationYear));
      setLoadingStudent(false);
    };
    loadStudent();
  }, [id]);

  const handleApprovePress = () => {
    if (!enrollmentYear.trim() || !graduationYear.trim()) return;
    setModalType('approve');
  };

  const handleRejectPress = () => {
    if (!rejectionReason.trim()) return;
    setModalType('reject');
  };

  const confirmAction = async () => {
    if (!id || !modalType) return;
    try {
      setSubmitting(true);
      const isApprove = modalType === 'approve';
      if (isApprove) {
        await approveStudent(id, kind, enrollmentYear, graduationYear);
      } else {
        await rejectStudent(id, kind, rejectionReason);
      }
      // Optimistically decrement the cached Pending Approvals count
      // so the admin sidebar badge drops by one IMMEDIATELY (the
      // layout's bus listener adopts the cached value on every emit).
      // The layout's 30 s timer will reconcile against the server
      // shortly after; the list page also re-fetches on its next
      // mount, so a wrong-by-one optimistic value heals quickly.
      const prev = getCachedPendingApprovals();
      if (prev != null) publishPendingApprovals(Math.max(prev - 1, 0));
      setModalType(null);
      popup.show({
        variant: 'success',
        title: isApprove ? 'Student approved' : 'Student rejected',
        message: 'They have been notified by email.',
        onClose: () => router.back(),
      });
    } catch (err: any) {
      popup.show({
        variant: 'error',
        title: 'Action failed',
        message: err?.message || 'Could not complete the action.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  /* ── Hero data ── */
  const headerName = student
    ? `${student.firstName ?? ''} ${student.lastName ?? ''}`.trim()
    : '';
  const subtitleParts = student
    ? [student.universityName, student.email].filter(Boolean)
    : [];

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.topRow}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color={PINK} />
        </Pressable>
        <Text style={styles.title}>
          {kind === 'RENEWAL'
            ? 'Review Renewal Request'
            : 'Review Student Application'}
        </Text>
      </View>

      {loadingStudent ? (
        <View style={styles.skeleton}>
          <ActivityIndicator size="large" color={PINK} />
        </View>
      ) : !student ? (
        <View style={styles.skeleton}>
          <Text style={styles.skeletonText}>
            Could not find this pending application. It may have already
            been approved or rejected.
          </Text>
        </View>
      ) : (
        <>
          {/* HERO — soft pink banner with avatar (if any), name, university
              + email, and a single pending chip. Mirrors the user-detail
              hero strip so the admin recognises the layout immediately. */}
          <View style={styles.hero}>
            <View style={styles.heroAccent} pointerEvents="none" />
            <View style={styles.heroRow}>
              {student.avatarUrl ? (
                <Pressable
                  onPress={() =>
                    setViewer({
                      visible: true,
                      url: String(student.avatarUrl),
                      kind: 'avatar',
                      title: 'Profile photo',
                    })
                  }
                  style={({ pressed }) => [pressed && { opacity: 0.85 }]}
                  accessibilityLabel="Open profile photo"
                >
                  <Image
                    source={{ uri: student.avatarUrl }}
                    style={styles.heroAvatar}
                  />
                  <View style={styles.heroAvatarBadge} pointerEvents="none">
                    <Ionicons name="expand-outline" size={11} color="#FFFFFF" />
                  </View>
                </Pressable>
              ) : (
                <View style={styles.heroAvatarFallback}>
                  <Ionicons name="person-outline" size={36} color={PINK} />
                </View>
              )}
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={styles.heroName} numberOfLines={2}>
                  {headerName || '—'}
                </Text>
                {subtitleParts.length ? (
                  <Text style={styles.heroSubtitle} numberOfLines={2}>
                    {subtitleParts.join(' • ')}
                  </Text>
                ) : null}
                <View style={styles.chipRow}>
                  <View style={styles.roleChip}>
                    <Text style={styles.roleChipText}>Student</Text>
                  </View>
                  <View style={styles.pendingChip}>
                    <Ionicons name="hourglass-outline" size={11} color="#FFFFFF" />
                    <Text style={styles.pendingChipText}>
                      {kind === 'RENEWAL' ? 'Renewal pending' : 'Pending review'}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </View>

          {/* DOCUMENTS — placed RIGHT under the hero so the admin's first
              click is the student card photo. Empty slots render as a
              muted "Not provided" pill instead of disappearing, so the
              admin always knows whether something is missing. */}
          <View style={styles.groupCard}>
            <View style={styles.groupHeader}>
              <View style={styles.groupIcon}>
                <Ionicons
                  name="document-attach-outline"
                  size={16}
                  color={PINK}
                />
              </View>
              <Text style={styles.groupTitle}>Documents</Text>
            </View>
            <View style={styles.docTilesRow}>
              <DocTile
                label="Student Card"
                icon="card-outline"
                url={student.studentCardUrl ?? null}
                onOpen={(u) =>
                  setViewer({
                    visible: true,
                    url: u,
                    kind: 'image',
                    title: 'Student Card',
                    downloadName: 'student-card',
                  })
                }
              />
              <DocTile
                label="CV"
                icon="document-text-outline"
                url={student.cvUrl ?? null}
                onOpen={(u) => {
                  // CV can be PDF or DOCX — for non-pdfs the MediaViewer
                  // falls through to the system browser/download anyway,
                  // so 'pdf' is the right default kind here.
                  const isPdf = u.toLowerCase().endsWith('.pdf');
                  setViewer({
                    visible: true,
                    url: u,
                    kind: isPdf ? 'pdf' : 'image',
                    title: 'CV',
                    downloadName: isPdf ? 'cv.pdf' : 'cv',
                  });
                }}
              />
            </View>
          </View>

          {/* GROUPS — Identity, Location, Education. Each is a chip
              grid mirroring the user-detail page. On a wide screen
              the cards wrap two-up; on mobile they stack. */}
          <View
            style={[styles.groupsRow, twoColumn && styles.groupsRowTwo]}
          >
            <View style={twoColumn ? styles.groupHalf : styles.groupFull}>
              <GroupCard title="Identity" icon="person-outline">
                <FieldChip label="Email" value={formatScalar(student.email)} />
                <FieldChip label="Phone" value={formatScalar(student.phone)} />
                <FieldChip
                  label="Date of Birth"
                  value={formatDate(student.dateOfBirth)}
                />
                <FieldChip label="Gender" value={formatScalar(student.gender)} />
                <FieldChip
                  label="Auth Provider"
                  value={prettyAuthProvider(student.authProvider)}
                />
                {/* Bio is the long-form text — full width so it wraps
                    naturally instead of being squeezed into a half slot. */}
                {student.bio ? (
                  <FieldChip label="Bio" value={student.bio} full />
                ) : null}
              </GroupCard>
            </View>

            <View style={twoColumn ? styles.groupHalf : styles.groupFull}>
              <GroupCard title="Location" icon="location-outline">
                <FieldChip
                  label="Country"
                  value={formatScalar(student.country)}
                />
                <FieldChip label="City" value={formatScalar(student.city)} />
                <FieldChip
                  label="Postal Code"
                  value={formatScalar(student.postalCode)}
                />
                <FieldChip
                  label="Address"
                  value={formatScalar(student.address)}
                />
              </GroupCard>
            </View>
          </View>

          <View
            style={[styles.groupsRow, twoColumn && styles.groupsRowTwo]}
          >
            <View style={twoColumn ? styles.groupHalf : styles.groupFull}>
              <GroupCard title="Education" icon="school-outline">
                <FieldChip
                  label="University"
                  value={formatScalar(student.universityName)}
                  full
                />
                <FieldChip
                  label="Field of Study"
                  value={formatScalar(student.fieldOfStudy)}
                />
                <FieldChip
                  label="Degree Level"
                  value={formatScalar(student.degreeLevel)}
                />
                <FieldChip
                  label="Enrollment Year"
                  value={formatScalar(student.enrollmentYear)}
                />
                <FieldChip
                  label="Graduation Year"
                  value={formatScalar(student.graduationYear)}
                />
              </GroupCard>
            </View>

            <View style={twoColumn ? styles.groupHalf : styles.groupFull}>
              <GroupCard title="Submitted" icon="time-outline">
                <FieldChip
                  label="Application Date"
                  value={formatDate(student.createdAt)}
                  full
                />
              </GroupCard>
            </View>
          </View>
        </>
      )}

      {/* APPROVE / REJECT — kept as the existing two-card layout the
          admin already knows. Year inputs guarded by handleApprovePress
          (no-op if either is blank), rejection input guarded similarly. */}
      <View style={styles.actionsGrid}>
        <View style={styles.actionCard}>
          <Text style={styles.actionTitle}>Approve this account</Text>
          <Text style={styles.helperText}>
            Fill these years manually before approving the student.
          </Text>
          <TextInput
            style={styles.input}
            placeholder="Enrollment Year *"
            placeholderTextColor="#9CA3AF"
            value={enrollmentYear}
            onChangeText={setEnrollmentYear}
            keyboardType="number-pad"
            maxLength={4}
          />
          <TextInput
            style={styles.input}
            placeholder="Graduation Year *"
            placeholderTextColor="#9CA3AF"
            value={graduationYear}
            onChangeText={setGraduationYear}
            keyboardType="number-pad"
            maxLength={4}
          />
          <Pressable style={styles.approveButton} onPress={handleApprovePress}>
            <Text style={styles.actionButtonText}>Approve</Text>
          </Pressable>
        </View>

        <View style={styles.actionCard}>
          <Text style={styles.actionTitle}>Reject this account</Text>
          {/* Reason: included in the rejection email body so the student
              knows what to fix. Not stored in any DB table currently — see
              StudentServiceImpl#rejectPendingStudent. */}
          <TextInput
            style={[styles.input, styles.reasonInput]}
            placeholder="Rejection Reason *"
            placeholderTextColor="#9CA3AF"
            value={rejectionReason}
            onChangeText={setRejectionReason}
            multiline
          />
          <Pressable style={styles.rejectButton} onPress={handleRejectPress}>
            <Text style={styles.actionButtonText}>Reject</Text>
          </Pressable>
        </View>
      </View>

      <Modal transparent visible={modalType !== null} animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Ionicons
              name={
                modalType === 'approve'
                  ? 'checkmark-circle-outline'
                  : 'warning-outline'
              }
              size={42}
              color={PINK}
            />
            <Text style={styles.modalTitle}>
              Are you sure you want to{' '}
              {modalType === 'approve' ? 'accept' : 'reject'}?
            </Text>

            {modalType === 'approve' && (
              <Text style={styles.modalDescription}>
                Enrollment Year: {enrollmentYear}{'\n'}
                Graduation Year: {graduationYear}
              </Text>
            )}
            {modalType === 'reject' && (
              <Text style={styles.modalDescription}>
                Reason: {rejectionReason}
              </Text>
            )}

            <View style={styles.modalButtons}>
              <Pressable
                style={styles.cancelModalButton}
                onPress={() => setModalType(null)}
              >
                <Text style={styles.cancelModalText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.confirmModalButton,
                  submitting && { opacity: 0.6 },
                ]}
                onPress={confirmAction}
                disabled={submitting}
              >
                <Text style={styles.confirmModalText}>
                  {submitting ? '...' : 'Yes'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {popup.element}

      {/* Shared in-app media viewer — student card opens as image,
          CV opens as PDF (or image fallback for DOCX). Same component
          the user-detail page uses, so the admin's tap behaviour is
          identical across both screens. */}
      <MediaViewer
        visible={viewer.visible}
        url={viewer.url}
        kind={viewer.kind}
        title={viewer.title}
        downloadName={viewer.downloadName}
        onClose={closeViewer}
      />
    </ScrollView>
  );
}

/* ─── Styles ─────────────────────────────────────────────────────────── */

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFF7FB' },
  content: {
    padding: isWeb ? 28 : 14,
    paddingBottom: isWeb ? 40 : 120,
    gap: isWeb ? 12 : 10,
    maxWidth: 1400,
    width: '100%',
    alignSelf: 'center',
  },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 6,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontSize: isWeb ? 30 : 24,
    fontWeight: '900',
    color: '#100525',
  },

  skeleton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 28,
    borderWidth: 1,
    borderColor: '#ECECF2',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  skeletonText: {
    color: '#7A7A8C',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },

  /* ── Hero ── */
  hero: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: isWeb ? 18 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
    overflow: 'hidden',
    position: 'relative',
  },
  heroAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 76,
    backgroundColor: '#FFF0F6',
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    position: 'relative',
  },
  heroAvatar: {
    width: isWeb ? 76 : 62,
    height: isWeb ? 76 : 62,
    borderRadius: isWeb ? 24 : 20,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  heroAvatarBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: PINK,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAvatarFallback: {
    width: isWeb ? 76 : 62,
    height: isWeb ? 76 : 62,
    borderRadius: isWeb ? 24 : 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroName: {
    fontSize: isWeb ? 22 : 18,
    fontWeight: '900',
    color: '#100525',
  },
  heroSubtitle: {
    fontSize: isWeb ? 13 : 12,
    fontWeight: '700',
    color: '#6B7280',
  },

  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  roleChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFE4EE',
    borderWidth: 1,
    borderColor: '#FFB8D2',
  },
  roleChipText: { fontSize: 11, fontWeight: '900', color: PINK },
  pendingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: PINK,
  },
  pendingChipText: { fontSize: 11, fontWeight: '900', color: '#FFFFFF' },

  /* ── Group cards ── */
  groupsRow: {
    flexDirection: 'column',
    gap: isWeb ? 12 : 10,
  },
  groupsRowTwo: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    alignItems: 'stretch',
  },
  groupHalf: {
    flexBasis: '49%',
    flexGrow: 1,
    minWidth: 320,
    flexDirection: 'column',
  },
  groupFull: { width: '100%' },

  groupCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 16 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
    flex: 1,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  groupIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#100525',
  },

  groupGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  /* ── Field chips ── */
  fieldChip: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 4,
  },
  fieldChipHalf: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 160,
  },
  fieldChipFull: {
    flexBasis: '100%',
  },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '900',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  fieldValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#100525',
    lineHeight: 18,
  },

  /* ── Documents (DocTile) ── */
  docTilesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  docTile: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 200,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  docTileActive: { backgroundColor: PINK },
  docTileEmpty: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  docTileIconActive: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  docTileIconEmpty: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: '#F1F1F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  docTileLabel: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#100525',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  docTileLabelActive: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#FFFFFF',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  docTileSubActive: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.85)',
    fontWeight: '700',
  },
  docTileSubEmpty: { fontSize: 11, color: '#9CA3AF', fontWeight: '700' },

  /* ── Approve / Reject action cards ── */
  actionsGrid: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: 18,
    marginTop: 8,
  },
  actionCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  actionTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 8,
  },
  helperText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7A7A8C',
    marginBottom: 14,
  },
  input: {
    height: 48,
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 14,
    fontWeight: '700',
    color: '#100525',
    backgroundColor: '#FFF7FB',
    marginBottom: 14,
  },
  reasonInput: {
    height: 92,
    paddingTop: 14,
    textAlignVertical: 'top',
  },
  approveButton: {
    height: 48,
    borderRadius: 14,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejectButton: {
    height: 48,
    borderRadius: 14,
    backgroundColor: '#E11D48',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
  },

  /* ── Confirmation modal ── */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(16, 5, 37, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalBox: {
    width: isWeb ? 420 : '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 26,
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#100525',
    textAlign: 'center',
    marginTop: 12,
    marginBottom: 12,
  },
  modalDescription: {
    fontSize: 14,
    fontWeight: '700',
    color: '#7A7A8C',
    textAlign: 'center',
    marginBottom: 22,
    lineHeight: 21,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  cancelModalButton: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#F1F1F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmModalButton: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelModalText: {
    color: '#7A7A8C',
    fontSize: 14,
    fontWeight: '900',
  },
  confirmModalText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },
});
