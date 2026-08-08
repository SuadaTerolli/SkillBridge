/**
 * /business/jobs/requests — the business's "Sent requests" page.
 *
 * A "job request" is the business-initiated invite (sent from
 * /business/search/[id] on a worker's profile). Before this page
 * existed, the business had no way to see what they'd sent — once a
 * request went out it just disappeared from their view until the
 * worker happened to respond. Now they get a tabbed Pending /
 * Accepted / Declined list with counts and per-card detail.
 *
 * Symmetric counterpart of /business/jobs (applications coming IN).
 */
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

type JobRequest = {
  id: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | string;
  requestedAt?: string | null;
  respondedAt?: string | null;
  jobId: string;
  jobTitle: string;
  jobStatus?: string | null;
  targetUserId: string;
  targetUserType: 'STUDENT' | 'OTHER_USER' | string;
  targetUserFirstName?: string | null;
  targetUserLastName?: string | null;
  targetUserAvatarUrl?: string | null;
};

const TABS = [
  { key: 'PENDING', label: 'Pending', icon: 'time-outline' },
  { key: 'ACCEPTED', label: 'Accepted', icon: 'checkmark-circle-outline' },
  { key: 'REJECTED', label: 'Declined', icon: 'close-circle-outline' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

function formatDate(date: string | null | undefined): string {
  if (!date) return '';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString();
}

function fullName(r: JobRequest): string {
  const first = (r.targetUserFirstName ?? '').trim();
  const last = (r.targetUserLastName ?? '').trim();
  const joined = `${first} ${last}`.trim();
  return joined || 'Unknown user';
}

export default function BusinessSentRequestsScreen() {
  const [requests, setRequests] = useState<JobRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>('PENDING');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getAccessToken();
      const res = await fetch(`${API_URL}/api/jobs/my-sent-requests`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setRequests(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message ?? 'Could not load your sent requests.');
      setRequests([]);
    } finally {
      setLoading(false);
    }
  };

  // useFocusEffect (instead of useEffect) so freshly-sent requests
  // appear immediately when the business returns to this screen after
  // tapping "Request worker" on a profile page.
  useFocusEffect(
    useCallback(() => {
      load();
    }, []),
  );

  const counts = useMemo(() => {
    const c: Record<TabKey, number> = { PENDING: 0, ACCEPTED: 0, REJECTED: 0 };
    for (const r of requests) {
      if (r.status === 'PENDING') c.PENDING += 1;
      else if (r.status === 'ACCEPTED') c.ACCEPTED += 1;
      else if (r.status === 'REJECTED') c.REJECTED += 1;
    }
    return c;
  }, [requests]);

  const visible = useMemo(
    () => requests.filter((r) => r.status === tab),
    [requests, tab],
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
            <Ionicons name="send-outline" size={12} color={PINK} />
            <Text style={styles.headerChipText}>Sent requests</Text>
          </View>
          <Text style={styles.title}>Job requests you've sent</Text>
          <Text style={styles.subtitle}>
            Every worker you've invited to a specific job. Pending ones
            are still waiting on a reply; accepted ones have already
            joined the job and moved it to In progress; declined ones
            are kept for your records.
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
              <Text style={styles.emptyTitle}>Couldn't load requests</Text>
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
                {tab === 'PENDING' && 'No pending requests'}
                {tab === 'ACCEPTED' && 'No accepted requests yet'}
                {tab === 'REJECTED' && 'No declined requests'}
              </Text>
              <Text style={styles.emptyText}>
                {tab === 'PENDING' &&
                  "Nothing's waiting on a worker. Send a request from a worker's profile to invite them to a specific job."}
                {tab === 'ACCEPTED' &&
                  "When a worker accepts a request, the job moves to In progress and shows up here."}
                {tab === 'REJECTED' &&
                  "Requests that were declined would appear here. None so far."}
              </Text>
              {tab === 'PENDING' ? (
                <Pressable
                  style={styles.actionButton}
                  onPress={() => router.push('/business/search' as any)}
                >
                  <Text style={styles.actionText}>Find workers</Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View style={styles.list}>
              {visible.map((r) => {
                const dateLabel =
                  tab === 'PENDING'
                    ? `Sent ${formatDate(r.requestedAt)}`
                    : `Responded ${formatDate(r.respondedAt)}`;
                const targetTypeLabel =
                  r.targetUserType === 'STUDENT' ? 'Student' : 'Other user';
                return (
                  <Pressable
                    key={r.id}
                    style={styles.card}
                    onPress={() =>
                      router.push(`/business/jobs/${r.jobId}` as any)
                    }
                  >
                    <View style={styles.cardTop}>
                      <Text style={styles.jobTitle}>{r.jobTitle}</Text>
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
                        <Text style={styles.badgeText}>{TABS.find((t) => t.key === tab)!.label}</Text>
                      </View>
                    </View>

                    <View style={styles.metaRow}>
                      <View style={styles.metaPill}>
                        <Ionicons
                          name="person-outline"
                          size={11}
                          color="#6B7280"
                        />
                        <Text style={styles.metaPillText}>{fullName(r)}</Text>
                      </View>
                      <View style={styles.metaPill}>
                        <Ionicons
                          name="ribbon-outline"
                          size={11}
                          color="#6B7280"
                        />
                        <Text style={styles.metaPillText}>
                          {targetTypeLabel}
                        </Text>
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
                    </View>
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

  // Tabs row — separate sizing per platform.
  // WEB: roomy content-sized pills in a clean row, gap 10, padding
  //   14, fontSize 12.5. No flex weirdness.
  // MOBILE: flex:1 distribution, tight padding + small font so the
  //   3 tabs (Pending / Accepted / Declined) share the screen width.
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
  jobTitle: { flex: 1, fontSize: 14.5, fontWeight: '900', color: '#100525' },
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
});
