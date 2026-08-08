import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { RequireAdminPermission } from '@/lib/adminAuth';
import { publishPendingApprovals } from '@/lib/notificationsBus';

const isWeb = Platform.OS === 'web';

type PendingStudent = {
  /** The route id we navigate to. For NEW signups this is the pending_signups
   *  row id; for RENEWALs this is the existing students.id. The detail page
   *  uses `kind` to decide which backend endpoint to hit. */
  id: string;
  kind: 'NEW' | 'RENEWAL';
  firstName: string;
  lastName: string;
  universityName: string;
  email: string;
  submittedDate: string;
  avatarUrl?: string | null;
};

/**
 * Fetch student signups awaiting admin approval. The backend's
 * /api/admin/pending-students endpoint now folds together two sources:
 *   1. New students from pending_signups (kind=NEW, has pendingSignupId)
 *   2. Existing students whose approvalStatus reverted to PENDING after they
 *      hit accountExpiresAt and re-submitted their student card
 *      (kind=RENEWAL, has studentId).
 */
async function getPendingApprovals(): Promise<PendingStudent[]> {
  const token = await getAccessToken();
  if (!token) return [];
  const res = await fetch(`${API_BASE_URL}/api/admin/pending-students`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return [];
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : []).map((r: any) => {
    const kind: 'NEW' | 'RENEWAL' = r.kind === 'RENEWAL' ? 'RENEWAL' : 'NEW';
    const id = kind === 'RENEWAL'
      ? r.studentId ?? r.id
      : r.pendingSignupId ?? r.id;
    return {
      id,
      kind,
      firstName: r.firstName ?? '',
      lastName: r.lastName ?? '',
      universityName: r.universityName ?? '',
      email: r.email ?? '',
      submittedDate: r.createdAt ?? r.submittedDate ?? '',
      avatarUrl: r.avatarUrl ?? null,
    };
  });
}

export default function PendingApprovalsScreen() {
  return (
    <RequireAdminPermission permission="APPROVE_STUDENTS">
      <PendingApprovalsContent />
    </RequireAdminPermission>
  );
}

function PendingApprovalsContent() {
  const [students, setStudents] = useState<PendingStudent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadPendingApprovals = async () => {
      setLoading(true);
      const result = await getPendingApprovals();
      setStudents(result);
      // Push the fresh count to the shared bus so the admin sidebar
      // badge updates the moment this list refreshes (e.g. right
      // after the admin returned here from approving / rejecting a
      // candidate).
      publishPendingApprovals(result.length);
      setLoading(false);
    };

    loadPendingApprovals();
  }, []);

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title}>Pending Approvals</Text>

      <Text style={styles.subtitle}>
        {students.length} students waiting for review
      </Text>

      <View style={styles.list}>
        {loading ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator size="large" color="#FF0A6C" />
            <Text style={styles.emptyText}>Loading pending approvals...</Text>
          </View>
        ) : students.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="checkmark-circle-outline" size={36} color="#FF0A6C" />
            <Text style={styles.emptyText}>No pending approvals.</Text>
          </View>
        ) : (
          students.map((student) => (
            <View key={`${student.kind}-${student.id}`} style={styles.row}>
              {/* Profile zone keeps avatar + identity packed into a
                  horizontal mini-row so mobile uses both axes instead of
                  stacking the avatar above the text. */}
              <View style={styles.profileZone}>
                {student.avatarUrl ? (
                  <Image source={{ uri: student.avatarUrl }} style={styles.avatar} />
                ) : (
                  <View style={styles.avatarFallback}>
                    <Ionicons name="person-outline" size={22} color="#FF0A6C" />
                  </View>
                )}

                <View style={styles.info}>
                  <View style={styles.nameRow}>
                    <Text style={styles.name} numberOfLines={1}>
                      {student.firstName} {student.lastName}
                    </Text>
                    {/* Renewal badge — makes it obvious at a glance which rows
                        are new sign-ups vs. existing students re-applying after
                        their account expired. */}
                    {student.kind === 'RENEWAL' ? (
                      <View style={styles.renewalBadge}>
                        <Text style={styles.renewalBadgeText}>Renewal</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.university} numberOfLines={1}>
                    {student.universityName}
                  </Text>
                  <Text style={styles.email} numberOfLines={1}>
                    {student.email}
                  </Text>
                  <Text style={styles.submitted}>
                    Submitted {formatDate(student.submittedDate)}
                  </Text>
                </View>
              </View>

              <Pressable
                style={styles.reviewButton}
                onPress={() =>
                  router.push(
                    `/admin/pending-approvals/${student.id}?kind=${student.kind}` as any,
                  )
                }
              >
                <Text style={styles.reviewButtonText}>Review</Text>
              </Pressable>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

function formatDate(date: string) {
  if (!date) return '-';

  return new Date(date).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  content: {
    padding: isWeb ? 32 : 18,
    paddingBottom: isWeb ? 40 : 120,
  },
  title: {
    fontSize: isWeb ? 30 : 26,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#7A7A8C',
    marginBottom: 24,
  },
  list: {
    gap: 12,
  },
  // Card row. Web: avatar + info + button on a single line.
  // Mobile: tighter vertical card — avatar+info on top, review button below
  // stretched to the row width so it's a clear primary action.
  row: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingVertical: isWeb ? 14 : 12,
    paddingHorizontal: isWeb ? 16 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
    flexDirection: isWeb ? 'row' : 'column',
    alignItems: isWeb ? 'center' : 'stretch',
    gap: isWeb ? 14 : 12,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  avatar: {
    width: isWeb ? 56 : 46,
    height: isWeb ? 56 : 46,
    borderRadius: isWeb ? 18 : 16,
  },
  avatarFallback: {
    width: isWeb ? 56 : 46,
    height: isWeb ? 56 : 46,
    borderRadius: isWeb ? 18 : 16,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Wraps avatar + identity so mobile uses horizontal space instead of
  // stacking the avatar above the text.
  profileZone: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    flex: isWeb ? 1 : undefined,
    minWidth: 0,
  },
  info: {
    flex: 1,
    gap: 3,
  },
  name: {
    fontSize: 16,
    fontWeight: '900',
    color: '#100525',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  renewalBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FF0A6C',
  },
  renewalBadgeText: {
    color: '#FF0A6C',
    fontSize: 11,
    fontWeight: '900',
  },
  university: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FF0A6C',
  },
  email: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7A7A8C',
  },
  submitted: {
    fontSize: 12,
    fontWeight: '700',
    color: '#9CA3AF',
  },
  reviewButton: {
    height: 42,
    borderRadius: 14,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    alignSelf: isWeb ? 'center' : 'stretch',
  },
  reviewButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 30,
    borderWidth: 1,
    borderColor: '#ECECF2',
    alignItems: 'center',
  },
  emptyText: {
    marginTop: 10,
    fontSize: 15,
    fontWeight: '800',
    color: '#7A7A8C',
  },
});