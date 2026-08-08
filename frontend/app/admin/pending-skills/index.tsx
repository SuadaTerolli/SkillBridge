import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { useAdminPopup } from '@/components/AdminPopup';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { RequireAdminPermission } from '@/lib/adminAuth';
import { publishPendingSkills } from '@/lib/notificationsBus';

const isWeb = Platform.OS === 'web';

type PendingSkill = {
  id: number;
  name: string;
  submittedByName: string;
  /** Businesses can submit skills too (from the post-job page's "Suggest
   *  a skill" flow), so the union has to include BUSINESS or the
   *  formatRole helper falls through to the OTHER_USER default and we
   *  end up rendering business-submitted skills as "Other User". */
  submittedByType: 'STUDENT' | 'OTHER_USER' | 'BUSINESS' | 'ADMIN';
  createdAt: string;
};

async function authedFetch(path: string, init?: RequestInit) {
  const token = await getAccessToken();
  if (!token) throw new Error('Not signed in');
  return fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init?.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
}

async function getPendingSkills(): Promise<PendingSkill[]> {
  try {
    const res = await authedFetch('/api/admin/skills/pending');
    if (!res.ok) return [];
    const rows = await res.json();
    return (Array.isArray(rows) ? rows : []).map((r: any) => ({
      id: r.id,
      name: r.name,
      submittedByName: r.submittedByName ?? '',
      // Pass through whatever the backend reports (STUDENT, OTHER_USER,
      // BUSINESS, ADMIN) — only fall back to OTHER_USER when the field
      // is genuinely missing. Previously this cast silently dropped any
      // value other than STUDENT / OTHER_USER, so a BUSINESS submission
      // was relabelled "Other User" on the admin page.
      submittedByType: (r.submittedByType ?? 'OTHER_USER') as
        | 'STUDENT'
        | 'OTHER_USER'
        | 'BUSINESS'
        | 'ADMIN',
      createdAt: r.createdAt ?? '',
    }));
  } catch {
    return [];
  }
}

async function approveSkill(id: number) {
  const res = await authedFetch(`/api/admin/skills/${id}/approve`, {
    method: 'PUT',
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Approve failed (${res.status})`);
  }
}

async function rejectSkill(id: number) {
  const res = await authedFetch(`/api/admin/skills/${id}/reject`, {
    method: 'PUT',
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Reject failed (${res.status})`);
  }
}

export default function PendingSkillsScreen() {
  return (
    <RequireAdminPermission permission="MANAGE_SKILLS">
      <PendingSkillsContent />
    </RequireAdminPermission>
  );
}

function PendingSkillsContent() {
  const [skills, setSkills] = useState<PendingSkill[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [selectedSkill, setSelectedSkill] = useState<PendingSkill | null>(null);
  const [modalType, setModalType] = useState<'approve' | 'reject' | null>(null);
  const popup = useAdminPopup();

  useEffect(() => {
    const loadSkills = async () => {
      setLoading(true);
      const result = await getPendingSkills();
      setSkills(result);
      // Snapshot to the shared bus so the sidebar Pending Skills
      // badge stays in sync with whatever this page just fetched
      // (handles the "just came back from another screen" case).
      publishPendingSkills(result.length);
      setLoading(false);
    };

    loadSkills();
  }, []);

  const openModal = (skill: PendingSkill, type: 'approve' | 'reject') => {
    setSelectedSkill(skill);
    setModalType(type);
  };

  const confirmAction = async () => {
    if (!selectedSkill || !modalType) return;

    try {
      setSubmitting(true);
      if (modalType === 'approve') {
        await approveSkill(selectedSkill.id);
      } else {
        await rejectSkill(selectedSkill.id);
      }
      const wasApprove = modalType === 'approve';
      setSkills((prev) => {
        const next = prev.filter((skill) => skill.id !== selectedSkill.id);
        // Sidebar badge stays accurate the instant the row is removed
        // from this list — no waiting on the 30 s poll.
        publishPendingSkills(next.length);
        return next;
      });
      setSelectedSkill(null);
      setModalType(null);
      popup.show({
        variant: 'success',
        title: wasApprove ? 'Skill approved' : 'Skill rejected',
        message: wasApprove
          ? 'The skill is now available for users to add to their profile.'
          : 'The skill submission has been removed.',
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

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title}>Pending Skill Submissions</Text>

      <View style={styles.list}>
        {loading ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator size="large" color="#FF0A6C" />
            <Text style={styles.emptyText}>Loading pending skills...</Text>
          </View>
        ) : skills.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="ribbon-outline" size={36} color="#FF0A6C" />
            <Text style={styles.emptyText}>No pending skill submissions.</Text>
          </View>
        ) : (
          skills.map((skill) => (
            <View key={skill.id} style={styles.row}>
              <View style={styles.iconBox}>
                <Ionicons name="ribbon-outline" size={24} color="#FF0A6C" />
              </View>

              <View style={styles.info}>
                <Text style={styles.skillName}>{skill.name}</Text>

                <Text style={styles.submittedBy}>
                  Submitted by {skill.submittedByName} (
                  {formatRole(skill.submittedByType)})
                </Text>

                <Text style={styles.submittedDate}>
                  Submitted {formatDate(skill.createdAt)}
                </Text>
              </View>

              <View style={styles.actions}>
                <Pressable
                  style={styles.approveButton}
                  onPress={() => openModal(skill, 'approve')}
                >
                  <Text style={styles.buttonText}>Approve</Text>
                </Pressable>

                <Pressable
                  style={styles.rejectButton}
                  onPress={() => openModal(skill, 'reject')}
                >
                  <Text style={styles.buttonText}>Reject</Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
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
              color="#FF0A6C"
            />

            <Text style={styles.modalTitle}>
              Are you sure you want to{' '}
              {modalType === 'approve' ? 'approve' : 'reject'} this skill?
            </Text>

            <Text style={styles.modalSkillName}>{selectedSkill?.name}</Text>

            <View style={styles.modalButtons}>
              <Pressable
                style={styles.cancelModalButton}
                onPress={() => {
                  setSelectedSkill(null);
                  setModalType(null);
                }}
              >
                <Text style={styles.cancelModalText}>Cancel</Text>
              </Pressable>

              <Pressable
                style={[styles.confirmModalButton, submitting && { opacity: 0.6 }]}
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
    </ScrollView>
  );
}

function formatRole(role: PendingSkill['submittedByType']) {
  if (role === 'STUDENT') return 'Student';
  if (role === 'BUSINESS') return 'Business';
  if (role === 'ADMIN') return 'Admin';
  return 'Other User';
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
    marginBottom: 24,
  },
  list: {
    gap: 12,
  },
  row: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#ECECF2',
    flexDirection: isWeb ? 'row' : 'column',
    alignItems: isWeb ? 'center' : 'flex-start',
    gap: 14,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  iconBox: {
    width: 52,
    height: 52,
    borderRadius: 18,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
    gap: 4,
  },
  skillName: {
    fontSize: 17,
    fontWeight: '900',
    color: '#100525',
  },
  submittedBy: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7A7A8C',
  },
  submittedDate: {
    fontSize: 12,
    fontWeight: '700',
    color: '#9CA3AF',
  },
  actions: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: 8,
    alignSelf: isWeb ? 'center' : 'stretch',
  },
  approveButton: {
    height: 42,
    borderRadius: 14,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  rejectButton: {
    height: 42,
    borderRadius: 14,
    backgroundColor: '#E11D48',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 13,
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
    textAlign: 'center',
  },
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
    marginBottom: 8,
  },
  modalSkillName: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FF0A6C',
    marginBottom: 24,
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
    backgroundColor: '#FF0A6C',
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