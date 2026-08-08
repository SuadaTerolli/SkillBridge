// app/admin/reports/user/[role]/[id].tsx
//
// Shows every report filed against a single user. Reached from
// /admin/reports → row click. Two actions:
//   1. Go to the reporter's profile (and to the reported user's profile).
//   2. Dismiss every open report against this user (MANAGE_REPORTS).
//
// Backend:
//   GET    /api/admin/reports/user/{type}/{id}            → list reports
//   DELETE /api/admin/reports/user/{type}/{id}/dismiss    → dismiss all

import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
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

const isWeb = Platform.OS === 'web';

type UserRole = 'student' | 'other_user' | 'business';

type Report = {
  id: string;
  reporterId: string;
  reporterName: string;
  reporterRole: UserRole;
  reason: string;
  description: string | null;
  createdAt: string;
};

async function fetchReports(role: UserRole, id: string): Promise<Report[]> {
  const token = await getAccessToken();
  if (!token) return [];
  const res = await fetch(
    `${API_BASE_URL}/api/admin/reports/user/${role}/${id}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) return [];
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : []).map((r: any) => ({
    id: r.id,
    reporterId: r.reporterId ?? r.reporterUserId ?? '',
    reporterName: r.reporterName ?? '',
    reporterRole: (r.reporterType ?? r.reporterRole ?? 'student').toLowerCase(),
    reason: r.reason ?? 'other',
    description: r.description ?? null,
    createdAt: r.createdAt ?? '',
  }));
}

async function dismissAll(role: UserRole, id: string) {
  const token = await getAccessToken();
  if (!token) throw new Error('Not signed in');
  const res = await fetch(
    `${API_BASE_URL}/api/admin/reports/user/${role}/${id}/dismiss`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Dismiss failed (${res.status})`);
  }
}

export default function ReportsForUserScreen() {
  return (
    <RequireAdminPermission permission="MANAGE_REPORTS">
      <ReportsForUserContent />
    </RequireAdminPermission>
  );
}

function ReportsForUserContent() {
  const { role, id } = useLocalSearchParams<{ role: UserRole; id: string }>();
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [dismissing, setDismissing] = useState(false);
  const popup = useAdminPopup();

  useEffect(() => {
    if (!role || !id) return;
    const load = async () => {
      setLoading(true);
      const list = await fetchReports(role, id);
      setReports(list);
      setLoading(false);
    };
    load();
  }, [role, id]);

  const onDismissAll = async () => {
    if (!role || !id) return;
    const ok = await new Promise<boolean>((resolve) =>
      popup.show({
        variant: 'confirm',
        title: 'Dismiss every report?',
        message: 'This dismisses all reports against this user. It cannot be undone.',
        confirmText: 'Dismiss',
        cancelText: 'Cancel',
        onClose: resolve,
      }),
    );
    if (!ok) return;
    try {
      setDismissing(true);
      await dismissAll(role, id);
      popup.show({
        variant: 'success',
        title: 'Reports dismissed',
        message: 'No reports remain against this user.',
        onClose: () => router.back(),
      });
    } catch (err: any) {
      popup.show({
        variant: 'error',
        title: 'Dismiss failed',
        message: err?.message || 'Could not dismiss the reports.',
      });
    } finally {
      setDismissing(false);
    }
  };

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerRow}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color="#FF0A6C" />
        </Pressable>
        <Text style={styles.title}>Reports against this user</Text>
      </View>

      {loading ? (
        <View style={styles.emptyBox}>
          <ActivityIndicator size="large" color="#FF0A6C" />
          <Text style={styles.emptyText}>Loading reports...</Text>
        </View>
      ) : reports.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="checkmark-circle-outline" size={36} color="#FF0A6C" />
          <Text style={styles.emptyText}>
            No active reports against this user.
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.actions}>
            <Pressable
              style={styles.viewUserButton}
              onPress={() =>
                router.push(`/admin/users/${role}/${id}` as any)
              }
            >
              <Ionicons name="person-outline" size={16} color="#FFFFFF" />
              <Text style={styles.viewUserText}>View reported user</Text>
            </Pressable>
            <Pressable
              style={[styles.dismissButton, dismissing && { opacity: 0.6 }]}
              onPress={onDismissAll}
              disabled={dismissing}
            >
              <Ionicons name="trash-outline" size={16} color="#FFFFFF" />
              <Text style={styles.dismissText}>
                {dismissing ? 'Dismissing…' : 'Dismiss all reports'}
              </Text>
            </Pressable>
          </View>

          {reports.map((r) => (
            <View key={r.id} style={styles.reportCard}>
              <View style={styles.reportTopRow}>
                <Text style={styles.reasonBadgeText}>
                  {formatReason(r.reason)}
                </Text>
                <Text style={styles.date}>{formatDate(r.createdAt)}</Text>
              </View>
              {r.description ? (
                <Text style={styles.description}>{r.description}</Text>
              ) : (
                <Text style={styles.descriptionMuted}>
                  Reporter didn't add a description.
                </Text>
              )}
              <View style={styles.reporterRow}>
                <Text style={styles.reporterLabel}>Reporter:</Text>
                <Text style={styles.reporterName}>
                  {r.reporterName || 'Anonymous'}{' '}
                  <Text style={styles.reporterRole}>
                    ({formatRole(r.reporterRole)})
                  </Text>
                </Text>
                {r.reporterId ? (
                  <Pressable
                    onPress={() =>
                      router.push(
                        `/admin/users/${r.reporterRole}/${r.reporterId}` as any,
                      )
                    }
                  >
                    <Text style={styles.profileLink}>View reporter →</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ))}
        </>
      )}

      {popup.element}
    </ScrollView>
  );
}

function formatRole(role: UserRole) {
  if (role === 'student') return 'Student';
  if (role === 'other_user') return 'Other User';
  return 'Business';
}

function formatReason(reason: string) {
  return reason
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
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
  page: { flex: 1, backgroundColor: '#FFF7FB' },
  content: {
    padding: isWeb ? 32 : 18,
    paddingBottom: isWeb ? 40 : 120,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 22,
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
    fontSize: isWeb ? 28 : 22,
    fontWeight: '900',
    color: '#100525',
    flex: 1,
  },
  // Always lay the two action buttons on one row, even on mobile.
  // Each button uses flex:1 + smaller paddings so they share the
  // available width without overflowing on narrow screens.
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 18,
  },
  viewUserButton: {
    flex: 1,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#FF0A6C',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  viewUserText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  dismissButton: {
    flex: 1,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#E11D48',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dismissText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  reportCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: '#ECECF2',
    marginBottom: 12,
  },
  reportTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  reasonBadgeText: {
    backgroundColor: '#FFF0F6',
    color: '#FF0A6C',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    fontSize: 12,
    fontWeight: '900',
  },
  date: { fontSize: 12, color: '#9CA3AF', fontWeight: '700' },
  description: { fontSize: 13.5, color: '#100525', lineHeight: 19 },
  descriptionMuted: {
    fontSize: 13,
    color: '#9CA3AF',
    fontStyle: 'italic',
  },
  reporterRow: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F1F6',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  reporterLabel: { fontSize: 12, color: '#7A7A8C', fontWeight: '800' },
  reporterName: { fontSize: 12.5, color: '#100525', fontWeight: '900' },
  reporterRole: { color: '#7A7A8C', fontWeight: '700' },
  profileLink: {
    color: '#FF0A6C',
    fontSize: 12,
    fontWeight: '900',
    marginLeft: 'auto',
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
    fontSize: 14,
    fontWeight: '800',
    color: '#7A7A8C',
    textAlign: 'center',
  },
});
