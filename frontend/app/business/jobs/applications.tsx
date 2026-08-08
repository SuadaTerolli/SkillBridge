/**
 * /business/jobs/applications — business-side "Applications received" page.
 *
 * The business already had per-job applicant lists on
 * /business/jobs/[id], but to see "what's new across ALL my jobs" they
 * had to click into each job. This page lists every application
 * received across every job they own, newest first, with a Pending /
 * Accepted / Rejected tab filter. Tapping an application card jumps
 * to that job's detail page so the business can accept / reject it
 * from there (the existing flow), without us re-implementing the
 * accept/reject machinery on this screen.
 *
 * Symmetric counterpart of /student/jobs/applications (student's
 * own outgoing applications). The visual design is identical so the
 * two screens read as one family.
 */
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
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
import { prettyAlert } from '@/components/PrettyAlert';
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

type Application = {
  id: string;
  jobId: string;
  jobTitle: string;
  jobStatus: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | string;
  applicantId: string;
  applicantType: 'STUDENT' | 'OTHER_USER' | string;
  applicantFirstName?: string | null;
  applicantLastName?: string | null;
  applicantAvatarUrl?: string | null;
  applicantAverageStars?: number | null;
  appliedAt?: string | null;
  respondedAt?: string | null;
};

const TABS = [
  { key: 'PENDING', label: 'Pending', icon: 'time-outline' },
  { key: 'ACCEPTED', label: 'Accepted', icon: 'checkmark-circle-outline' },
  { key: 'REJECTED', label: 'Rejected', icon: 'close-circle-outline' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

function formatDate(date: string | null | undefined): string {
  if (!date) return '';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString();
}

function fullName(a: Application): string {
  const first = (a.applicantFirstName ?? '').trim();
  const last = (a.applicantLastName ?? '').trim();
  const joined = `${first} ${last}`.trim();
  return joined || 'Unknown applicant';
}

export default function BusinessApplicationsScreen() {
  const [apps, setApps] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>('PENDING');
  const [error, setError] = useState<string | null>(null);
  // Per-row action lock — disables the Accept/Decline buttons on the
  // row currently being mutated so the user doesn't fire two PUTs in
  // a row.
  const [busyRow, setBusyRow] = useState<string | null>(null);

  /**
   * PUT /api/jobs/{jobId}/applications/{appId}/accept — same endpoint
   * the per-job detail page uses. Per spec: accepting from THIS page
   * assigns the worker directly, which the backend already wires up
   * (wipes other apps/requests, transitions job → IN_PROGRESS).
   */
  const acceptApplication = async (a: Application) => {
    const ok = await prettyAlert({
      title: `Assign ${fullName(a)} to "${a.jobTitle}"?`,
      message:
        "They'll be marked as the assigned worker. Every other application + pending request on this job will be removed.",
      kind: 'warning',
      confirm: true,
      okText: 'Assign worker',
      cancelText: 'Cancel',
    });
    if (!ok) return;
    try {
      setBusyRow(a.id);
      const token = await getAccessToken();
      const res = await fetch(
        `${API_URL}/api/jobs/${a.jobId}/applications/${a.id}/accept`,
        {
          method: 'PUT',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        },
      );
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        let detail = txt;
        try { detail = JSON.parse(txt).message || txt; } catch { /* keep */ }
        throw new Error(detail || `HTTP ${res.status}`);
      }
      await prettyAlert({
        title: 'Worker assigned',
        message: `${fullName(a)} is now on "${a.jobTitle}". Mark it as completed once the work is done.`,
        kind: 'success',
      });
      load();
    } catch (err: any) {
      prettyAlert({
        title: "Couldn't accept",
        message: err?.message || 'Please try again.',
        kind: 'error',
      });
    } finally {
      setBusyRow(null);
    }
  };

  /** PUT /api/jobs/{jobId}/applications/{appId}/reject. */
  const declineApplication = async (a: Application) => {
    const ok = await prettyAlert({
      title: 'Decline this applicant?',
      message: `${fullName(a)} will be notified that their application was not selected.`,
      kind: 'warning',
      confirm: true,
      okText: 'Decline',
      cancelText: 'Keep pending',
    });
    if (!ok) return;
    try {
      setBusyRow(a.id);
      const token = await getAccessToken();
      const res = await fetch(
        `${API_URL}/api/jobs/${a.jobId}/applications/${a.id}/reject`,
        {
          method: 'PUT',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        },
      );
      if (!res.ok && res.status !== 204) {
        const txt = await res.text().catch(() => '');
        let detail = txt;
        try { detail = JSON.parse(txt).message || txt; } catch { /* keep */ }
        throw new Error(detail || `HTTP ${res.status}`);
      }
      await prettyAlert({
        title: 'Applicant declined',
        message: "They've been notified.",
        kind: 'info',
      });
      load();
    } catch (err: any) {
      prettyAlert({
        title: "Couldn't decline",
        message: err?.message || 'Please try again.',
        kind: 'error',
      });
    } finally {
      setBusyRow(null);
    }
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getAccessToken();
      const res = await fetch(
        `${API_URL}/api/jobs/applications-received?_=${Date.now()}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          cache: 'no-store' as any,
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setApps(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message ?? 'Could not load applications.');
      setApps([]);
    } finally {
      setLoading(false);
    }
  };

  // useFocusEffect so coming back from a job detail page where the
  // business just accepted / rejected an applicant refreshes the list
  // automatically — no pull-to-refresh required.
  useFocusEffect(
    useCallback(() => {
      load();
    }, []),
  );

  const counts = useMemo(() => {
    const c: Record<TabKey, number> = { PENDING: 0, ACCEPTED: 0, REJECTED: 0 };
    for (const a of apps) {
      if (a.status === 'PENDING') c.PENDING += 1;
      else if (a.status === 'ACCEPTED') c.ACCEPTED += 1;
      else if (a.status === 'REJECTED') c.REJECTED += 1;
    }
    return c;
  }, [apps]);

  const visible = useMemo(
    () => apps.filter((a) => a.status === tab),
    [apps, tab],
  );

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.pageInner}>
        <Pressable
          onPress={() => router.push('/business/jobs' as any)}
          style={styles.backRow}
          accessibilityLabel="Back to jobs"
        >
          <Ionicons name="chevron-back" size={20} color={PINK} />
          <Text style={styles.backRowText}>Back to jobs</Text>
        </Pressable>

        <View style={styles.headerStrip}>
          <View style={styles.headerChip}>
            <Ionicons name="document-text-outline" size={12} color={PINK} />
            <Text style={styles.headerChipText}>Applications received</Text>
          </View>
          <Text style={styles.title}>Applications across all your jobs</Text>
          <Text style={styles.subtitle}>
            Every student or skilled user who has applied to one of your
            jobs lands here. Tap a card to open the job and accept or
            reject the applicant.
          </Text>
        </View>

        <View style={styles.tabRow}>
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <Pressable
                key={t.key}
                style={[styles.tab, active && styles.tabActive]}
                onPress={() => setTab(t.key)}
              >
                {isWeb ? (
                  <Ionicons
                    name={t.icon}
                    size={14}
                    color={active ? '#FFFFFF' : PINK}
                  />
                ) : null}
                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                  {t.label} ({counts[t.key]})
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.section}>
          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={PINK} />
            </View>
          ) : error ? (
            <View style={styles.empty}>
              <Ionicons name="alert-circle-outline" size={28} color="#DC2626" />
              <Text style={styles.emptyTitle}>Couldn't load applications</Text>
              <Text style={styles.emptyText}>{error}</Text>
              <Pressable style={styles.actionButton} onPress={load}>
                <Text style={styles.actionText}>Try again</Text>
              </Pressable>
            </View>
          ) : visible.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons
                name={
                  tab === 'PENDING'
                    ? 'paper-plane-outline'
                    : tab === 'ACCEPTED'
                    ? 'checkmark-done-outline'
                    : 'close-circle-outline'
                }
                size={32}
                color={PINK}
              />
              <Text style={styles.emptyTitle}>
                {tab === 'PENDING' && 'No pending applications'}
                {tab === 'ACCEPTED' && 'No accepted applications yet'}
                {tab === 'REJECTED' && 'No rejected applications'}
              </Text>
              <Text style={styles.emptyText}>
                {tab === 'PENDING' &&
                  "Nothing's waiting on you. New applications across your jobs will appear here."}
                {tab === 'ACCEPTED' &&
                  'When you accept an applicant, they show up here. The job auto-moves to In progress.'}
                {tab === 'REJECTED' &&
                  'Applicants you (or the system) rejected appear here for your records.'}
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {visible.map((a) => {
                const dateLabel =
                  tab === 'PENDING'
                    ? `Applied ${formatDate(a.appliedAt)}`
                    : `Responded ${formatDate(a.respondedAt)}`;
                const typeLabel =
                  a.applicantType === 'STUDENT' ? 'Student' : 'Other user';
                return (
                  <Pressable
                    key={a.id}
                    style={styles.card}
                    onPress={() =>
                      router.push(`/business/jobs/${a.jobId}` as any)
                    }
                  >
                    <View style={styles.cardTop}>
                      <View style={styles.applicantSide}>
                        {a.applicantAvatarUrl ? (
                          <Image
                            source={{ uri: a.applicantAvatarUrl }}
                            style={styles.avatar}
                          />
                        ) : (
                          <View style={styles.avatarFallback}>
                            <Text style={styles.avatarText}>
                              {(a.applicantFirstName ?? '?').charAt(0)}
                              {(a.applicantLastName ?? '').charAt(0)}
                            </Text>
                          </View>
                        )}
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={styles.applicantName} numberOfLines={1}>
                            {fullName(a)}
                          </Text>
                          <Text style={styles.jobTitle} numberOfLines={1}>
                            applied to {a.jobTitle}
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.badge,
                          tab === 'PENDING'
                            ? styles.pendingBadge
                            : tab === 'ACCEPTED'
                            ? styles.acceptedBadge
                            : styles.rejectedBadge,
                        ]}
                      >
                        <Text style={styles.badgeText}>
                          {TABS.find((t) => t.key === tab)!.label}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.metaRow}>
                      <View style={styles.metaPill}>
                        <Ionicons
                          name="ribbon-outline"
                          size={11}
                          color="#6B7280"
                        />
                        <Text style={styles.metaPillText}>{typeLabel}</Text>
                      </View>
                      {dateLabel ? (
                        <View style={styles.metaPill}>
                          <Ionicons
                            name="calendar-outline"
                            size={11}
                            color="#6B7280"
                          />
                          <Text style={styles.metaPillText}>{dateLabel}</Text>
                        </View>
                      ) : null}
                      {a.applicantAverageStars != null ? (
                        <View style={styles.metaPill}>
                          <Ionicons name="star" size={11} color={PINK} />
                          <Text style={styles.metaPillText}>
                            {Number(a.applicantAverageStars).toFixed(1)}
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    {/* Accept / Decline pair — only on PENDING cards.
                        Accept assigns the worker directly (backend
                        wipes other apps/requests, job → IN_PROGRESS).
                        stopPropagation so the tap doesn't also fire
                        the card's onPress that navigates to detail. */}
                    {tab === 'PENDING' ? (
                      <View style={styles.rowActions}>
                        <Pressable
                          style={({ pressed }) => [
                            styles.acceptBtn,
                            pressed && { opacity: 0.92 },
                            busyRow === a.id && styles.btnBusy,
                          ]}
                          onPress={(e: any) => {
                            e?.stopPropagation?.();
                            acceptApplication(a);
                          }}
                          disabled={busyRow === a.id}
                        >
                          {busyRow === a.id ? (
                            <ActivityIndicator color="#FFFFFF" />
                          ) : (
                            <>
                              <Ionicons
                                name="checkmark"
                                size={14}
                                color="#FFFFFF"
                              />
                              <Text style={styles.acceptBtnText}>Accept</Text>
                            </>
                          )}
                        </Pressable>
                        <Pressable
                          style={({ pressed }) => [
                            styles.declineBtn,
                            pressed && { opacity: 0.92 },
                            busyRow === a.id && styles.btnBusy,
                          ]}
                          onPress={(e: any) => {
                            e?.stopPropagation?.();
                            declineApplication(a);
                          }}
                          disabled={busyRow === a.id}
                        >
                          <Ionicons name="close" size={14} color="#D80000" />
                          <Text style={styles.declineBtnText}>Decline</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFF7FB' },
  content: {
    padding: isWeb ? 28 : 14,
    paddingBottom: 100,
    alignItems: 'center',
  },
  pageInner: { width: '100%', maxWidth: 1100, gap: 14 },

  loadingBox: { alignItems: 'center', justifyContent: 'center', padding: 28 },

  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  backRowText: { color: PINK, fontSize: 13, fontWeight: '900' },

  headerStrip: { gap: 8 },
  headerChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  headerChipText: { color: PINK, fontWeight: '900', fontSize: 11 },
  title: { fontSize: isWeb ? 28 : 22, fontWeight: '900', color: '#100525' },
  subtitle: {
    fontSize: 13,
    color: '#6B7280',
    lineHeight: 19,
    fontWeight: '600',
  },

  tabRow: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    gap: isWeb ? 10 : 4,
  },
  tab: {
    flex: isWeb ? undefined : 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: isWeb ? 6 : 3,
    paddingVertical: isWeb ? 9 : 7,
    paddingHorizontal: isWeb ? 14 : 4,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  tabActive: { backgroundColor: PINK, borderColor: PINK },
  tabText: {
    fontSize: isWeb ? 12.5 : 10,
    fontWeight: '900',
    color: PINK,
    textAlign: 'center',
  },
  tabTextActive: { color: '#FFFFFF' },

  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 16 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },

  list: { gap: 12 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    gap: 10,
    shadowColor: PINK,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  applicantSide: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 12,
  },
  avatarFallback: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  avatarText: { color: PINK, fontWeight: '900', fontSize: 13 },
  applicantName: {
    fontSize: 14,
    fontWeight: '900',
    color: '#100525',
  },
  jobTitle: { fontSize: 12, color: '#6B7280', fontWeight: '700' },

  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '900', color: '#100525' },
  pendingBadge: { backgroundColor: '#FFF3CD' },
  acceptedBadge: { backgroundColor: '#DFF8E8' },
  rejectedBadge: { backgroundColor: '#F1F1F6' },

  metaRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  metaPillText: { fontSize: 10.5, color: '#100525', fontWeight: '800' },

  empty: { padding: 26, alignItems: 'center', gap: 8 },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#100525',
    marginTop: 4,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 12.5,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 360,
    fontWeight: '700',
  },
  actionButton: {
    marginTop: 6,
    paddingHorizontal: 18,
    height: 42,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },

  // Inline Accept / Decline pair on each PENDING card. Accept is solid
  // pink, Decline is a red ghost pill so the two actions read as
  // primary vs. secondary without either being visually hidden.
  //
  // The earlier `flexBasis: '100%'` (on mobile only) was the cause of
  // the off-screen overflow the user reported: with two `flex: 1`
  // children each ALSO demanding 100% basis, React Native's flex math
  // tried to give them the full row width each, which pushed the
  // second pill past the parent edge. Both buttons now use the same
  // `flex: 1` with `minWidth: 0` (web's default sufficient-shrink hint)
  // so they always split the row 50/50 with the 8 px gap.
  rowActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
    width: '100%',
  },
  acceptBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: PINK,
  },
  acceptBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 12.5 },
  declineBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#FFCDCD',
  },
  declineBtnText: { color: '#D80000', fontWeight: '900', fontSize: 12.5 },
  btnBusy: { opacity: 0.6 },
});
