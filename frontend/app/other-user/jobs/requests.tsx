/**
 * /other-user/jobs/requests — the student's "Incoming requests" page.
 *
 * A "job request" is the business-initiated invite (the business goes
 * to a worker's profile and asks them to take a specific job). Before
 * this page existed, those invites lived only as notification cards in
 * /other-user/notifications — easy to miss, impossible to look back at
 * once dismissed. Now there's a dedicated tabbed list with in-place
 * Accept / Decline so the student doesn't have to dig through every
 * notification to find a pending invite.
 *
 * Symmetric counterpart of the business's /business/jobs/requests
 * (outgoing) and of the student's /other-user/jobs/applications (own
 * applications).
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
import { prettyAlert } from '@/components/PrettyAlert';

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
  businessId?: string | null;
  businessName?: string | null;
  businessLogoUrl?: string | null;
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

function showMessage(msg: string, kind: 'info' | 'success' | 'warning' | 'error' = 'info') {
  prettyAlert({ title: 'Job request', message: msg, kind });
}

export default function OtherUserIncomingRequestsScreen() {
  const [requests, setRequests] = useState<JobRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('PENDING');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getAccessToken();
      const res = await fetch(`${API_URL}/api/jobs/my-incoming-requests`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setRequests(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message ?? 'Could not load your requests.');
      setRequests([]);
    } finally {
      setLoading(false);
    }
  };

  // useFocusEffect so a business sending a new request to the student
  // shows up the next time the student opens this tab — no manual
  // refresh, no stale list.
  useFocusEffect(
    useCallback(() => {
      load();
    }, []),
  );

  const respond = async (requestId: string, accept: boolean) => {
    if (respondingId) return; // guard against double-tap
    setRespondingId(requestId);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Please sign in again and retry.');
      const res = await fetch(
        `${API_URL}/api/jobs/job-requests/${requestId}/respond`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ accept }),
        },
      );
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(txt || `Could not respond (HTTP ${res.status}).`);
      }
      // Optimistic update so the card animates to its new tab right
      // away; then reload from the server so jobStatus / respondedAt
      // are up to date.
      setRequests((prev) =>
        prev.map((r) =>
          r.id === requestId
            ? { ...r, status: accept ? 'ACCEPTED' : 'REJECTED', respondedAt: new Date().toISOString() }
            : r,
        ),
      );
      showMessage(
        accept
          ? 'Job request accepted. The business has been notified.'
          : 'Job request declined.',
        accept ? 'success' : 'info',
      );
      // Re-fetch in the background — don't await so the UI stays
      // responsive. Errors here are non-fatal (the optimistic state
      // is already correct).
      void load();
    } catch (err: any) {
      showMessage(err?.message || 'Could not respond to the request.', 'error');
    } finally {
      setRespondingId(null);
    }
  };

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
          onPress={() => router.push('/other-user/jobs/home' as any)}
          style={styles.backRow}
          accessibilityLabel="Back to jobs"
        >
          <Ionicons name="chevron-back" size={20} color={PINK} />
          <Text style={styles.backRowText}>Back to jobs</Text>
        </Pressable>

        <View style={styles.headerStrip}>
          <View style={styles.headerChip}>
            <Ionicons name="mail-unread-outline" size={12} color={PINK} />
            <Text style={styles.headerChipText}>Incoming requests</Text>
          </View>
          <Text style={styles.title}>Businesses inviting you</Text>
          <Text style={styles.subtitle}>
            Businesses can invite you directly to a specific job. Pending
            invites are still waiting on your reply — accept to start
            the job, decline to dismiss. Past responses stay here so you
            have a record.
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
                    ? 'mail-outline'
                    : tab === 'ACCEPTED'
                    ? 'checkmark-done-outline'
                    : 'close-circle-outline'
                }
                size={32}
                color={PINK}
              />
              <Text style={styles.emptyTitle}>
                {tab === 'PENDING' && 'No pending invites'}
                {tab === 'ACCEPTED' && 'No accepted invites yet'}
                {tab === 'REJECTED' && 'Nothing declined'}
              </Text>
              <Text style={styles.emptyText}>
                {tab === 'PENDING' &&
                  "Nothing's waiting on you. When a business invites you to a specific job, it'll appear here."}
                {tab === 'ACCEPTED' &&
                  'When you accept an invite, the job becomes part of your active work and shows up here as a record.'}
                {tab === 'REJECTED' &&
                  "Declined invites would appear here. None so far."}
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {visible.map((r) => {
                const dateLabel =
                  tab === 'PENDING'
                    ? `Sent ${formatDate(r.requestedAt)}`
                    : `Responded ${formatDate(r.respondedAt)}`;
                const busy = respondingId === r.id;
                return (
                  <View key={r.id} style={styles.card}>
                    <Pressable
                      onPress={() =>
                        router.push(`/other-user/jobs/${r.jobId}` as any)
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
                          <Text style={styles.badgeText}>
                            {TABS.find((t) => t.key === tab)!.label}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.metaRow}>
                        {r.businessName ? (
                          <View style={styles.metaPill}>
                            <Ionicons
                              name="business-outline"
                              size={11}
                              color="#6B7280"
                            />
                            <Text style={styles.metaPillText}>
                              {r.businessName}
                            </Text>
                          </View>
                        ) : null}
                        {dateLabel ? (
                          <View style={styles.metaPill}>
                            <Ionicons
                              name="calendar-outline"
                              size={11}
                              color="#6B7280"
                            />
                            <Text style={styles.metaPillText}>
                              {dateLabel}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </Pressable>

                    {/* Accept / Decline only on PENDING. Once responded
                        the card is read-only so the history stays
                        truthful — past decisions can't be flipped. */}
                    {tab === 'PENDING' ? (
                      <View style={styles.actionRow}>
                        <Pressable
                          style={[
                            styles.declineButton,
                            busy && { opacity: 0.6 },
                          ]}
                          onPress={() => respond(r.id, false)}
                          disabled={busy}
                        >
                          <Text style={styles.declineText}>Decline</Text>
                        </Pressable>
                        <Pressable
                          style={[
                            styles.acceptButton,
                            busy && { opacity: 0.6 },
                          ]}
                          onPress={() => respond(r.id, true)}
                          disabled={busy}
                        >
                          {busy ? (
                            <ActivityIndicator color="#FFFFFF" size="small" />
                          ) : (
                            <Text style={styles.acceptText}>Accept</Text>
                          )}
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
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

  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  acceptButton: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  declineButton: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineText: { color: PINK, fontSize: 13, fontWeight: '900' },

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
