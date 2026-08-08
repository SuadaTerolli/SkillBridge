/**
 * /student/jobs/applications — the student's "what's the status of every
 * job I applied to" page.
 *
 * The audit found that the backend has always exposed
 * `GET /api/jobs/my-applications` but the frontend had nowhere to render
 * it — so a student who applied for a job had to wait for a
 * notification, and even then they couldn't easily look up what they'd
 * applied to, who accepted them, or what's still pending. This page
 * fills that gap with four tabs (Pending, In progress, Completed,
 * Rejected) and per-application cards that link to the live job detail.
 *
 * Mirrors the pattern used by the business-side `/business/jobs` index,
 * including the per-tab counts and the empty states.
 */
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';

/**
 * Defer router.push by one microtask. Stops the rare
 * "Attempted to navigate before mounting the Root Layout component"
 * error that fires when a button is tapped while another route
 * transition is still settling (e.g. right after a payment redirect
 * lands the user on this page).
 */
const safePush = (target: any) => {
  setTimeout(() => {
    try {
      router.push(target);
    } catch (e) {
      console.warn('[applications] navigation deferred and still failed:', e);
    }
  }, 0);
};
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

type Application = {
  id: string;
  jobId: string;
  jobTitle: string;
  jobStatus: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | string;
  businessName?: string | null;
  appliedAt?: string | null;
  respondedAt?: string | null;
};

// Three tabs only — Pending / Accepted / Rejected. The job-status
// split (in-progress vs completed) used to live here, but the user
// asked for a dedicated "My jobs" page for accepted jobs; this page
// is purely about APPLICATION status now (did the business reply
// pending / yes / no). The in-progress / completed view of accepted
// applications lives on /student/jobs/my-jobs.
const TABS = [
  { key: 'PENDING', label: 'Pending', icon: 'time-outline' },
  { key: 'ACCEPTED', label: 'Accepted', icon: 'checkmark-circle-outline' },
  { key: 'REJECTED', label: 'Rejected', icon: 'close-circle-outline' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

/**
 * Map an Application to its tab bucket. Now a 1:1 mapping from
 * JobApplication.status (PENDING / ACCEPTED / REJECTED) because the
 * in-progress / completed split moved to /student/jobs/my-jobs.
 */
function tabFor(app: Application): TabKey {
  if (app.status === 'PENDING') return 'PENDING';
  if (app.status === 'REJECTED') return 'REJECTED';
  if (app.status === 'ACCEPTED') return 'ACCEPTED';
  // Defensive — unknown application status falls into Pending so the
  // user at least sees it somewhere.
  return 'PENDING';
}

function formatDate(date: string | null | undefined): string {
  if (!date) return '';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString();
}

export default function StudentApplicationsScreen() {
  const [apps, setApps] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>('PENDING');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getAccessToken();
      const res = await fetch(`${API_URL}/api/jobs/my-applications`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setApps(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message ?? 'Could not load your applications.');
      setApps([]);
    } finally {
      setLoading(false);
    }
  };

  // useFocusEffect keeps the list fresh — a business accepting or
  // rejecting an application in the background will be reflected the
  // next time the student opens this tab.
  useFocusEffect(
    useCallback(() => {
      load();
    }, []),
  );

  // Counts per tab so the user sees "Pending (2)" without having to
  // flip through every bucket.
  const counts = useMemo(() => {
    const c: Record<TabKey, number> = {
      PENDING: 0,
      ACCEPTED: 0,
      REJECTED: 0,
    };
    for (const a of apps) c[tabFor(a)] += 1;
    return c;
  }, [apps]);

  const visible = useMemo(
    () => apps.filter((a) => tabFor(a) === tab),
    [apps, tab],
  );

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.pageInner}>
        {/* Top-level page — no back arrow on web (sidebar handles it)
            and no back arrow on mobile either, matching the rest of
            the student top-level pages. */}
        {/* Back arrow inline with the page title — the user wanted
            a way to step back to the jobs home from both web and
            mobile (the sidebar/tab bar handles top-level navigation,
            but this is a sub-page so a dedicated back arrow makes
            the relationship explicit). */}
        <Pressable
          onPress={() => safePush('/other-user/jobs/home' as any)}
          style={styles.backRow}
          accessibilityLabel="Back to jobs"
        >
          <Ionicons name="chevron-back" size={20} color={PINK} />
          <Text style={styles.backRowText}>Back to jobs</Text>
        </Pressable>

        <View style={styles.headerStrip}>
          <View style={styles.headerChip}>
            <Ionicons name="document-text-outline" size={12} color={PINK} />
            <Text style={styles.headerChipText}>My applications</Text>
          </View>
          <Text style={styles.title}>Your job applications</Text>
          <Text style={styles.subtitle}>
            Track every job you've applied to. Pending applications are
            still waiting on the business; accepted ones become your
            active work; completed ones are part of your history.
          </Text>
        </View>

        {/* Status filter tabs. On mobile we drop the icon so the
            label has the entire pill width — without that, "In
            progress (5)" was overflowing the narrow 25%-width
            slice when all 4 tabs share a row. */}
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
                <Text
                  style={[styles.tabText, active && styles.tabTextActive]}
                >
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
              <Pressable style={styles.retryButton} onPress={load}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : visible.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons
                name={
                  tab === 'PENDING'
                    ? 'paper-plane-outline'
                    : tab === 'ACCEPTED'
                    ? 'trophy-outline'
                    : 'happy-outline'
                }
                size={32}
                color={PINK}
              />
              <Text style={styles.emptyTitle}>
                {tab === 'PENDING' ? 'Nothing pending'
                  : tab === 'ACCEPTED' ? 'No accepted jobs yet'
                  : 'No rejections — great work'}
              </Text>
              <Text style={styles.emptyText}>
                {tab === 'PENDING'
                  ? "You haven't applied to any jobs that are still waiting on a response."
                  : tab === 'ACCEPTED'
                  ? 'When a business accepts your application, the job lands here so you can pick up where you left off.'
                  : "Rejected applications would appear here. You're not in that bucket — keep going!"}
              </Text>
              {tab === 'PENDING' || tab === 'ACCEPTED' ? (
                <Pressable
                  style={styles.browseButton}
                  onPress={() => safePush('/other-user/jobs/home' as any)}
                >
                  <Text style={styles.browseText}>Browse jobs</Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View style={styles.list}>
              {visible.map((app) => {
                const dateLabel =
                  app.status === 'PENDING'
                    ? `Applied ${formatDate(app.appliedAt)}`
                    : `Responded ${formatDate(app.respondedAt)}`;
                return (
                  <Pressable
                    key={app.id}
                    style={({ pressed }) => [
                      styles.card,
                      tab === 'ACCEPTED' && styles.cardInProgress,
                      pressed && { transform: [{ scale: 0.998 }], opacity: 0.96 },
                    ]}
                    onPress={() =>
                      safePush(`/other-user/jobs/${app.jobId}` as any)
                    }
                  >
                    {/* Top-of-card success strip — gold trophy + one-line
                        message so the accepted state instantly reads as
                        a win when the student lands on this tab. */}
                    {tab === 'ACCEPTED' ? (
                      <View style={styles.acceptedStrip}>
                        <Ionicons name="trophy" size={13} color="#7A4A00" />
                        <Text style={styles.acceptedStripText}>
                          The business accepted you — this one's yours!
                        </Text>
                      </View>
                    ) : null}

                    <View style={styles.cardTop}>
                      <Text style={styles.jobTitle}>{app.jobTitle}</Text>
                      <View
                        style={[
                          styles.badge,
                          tab === 'PENDING'
                            ? styles.pendingBadge
                            : tab === 'ACCEPTED'
                            ? styles.progressBadge
                            : styles.rejectedBadge,
                        ]}
                      >
                        <Text style={styles.badgeText}>
                          {tab === 'PENDING' && 'Pending'}
                          {tab === 'ACCEPTED' && 'Accepted'}
                          {tab === 'REJECTED' && 'Rejected'}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.metaRow}>
                      {app.businessName ? (
                        <View style={styles.metaPill}>
                          <Ionicons
                            name="business-outline"
                            size={11}
                            color="#6B7280"
                          />
                          <Text style={styles.metaPillText}>
                            {app.businessName}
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
                          <Text style={styles.metaPillText}>{dateLabel}</Text>
                        </View>
                      ) : null}
                    </View>

                    {/* Accepted card surfaces a follow-up CTA: open the
                        job detail so the student can see the next steps
                        (chat with business, mark milestones, etc.). */}
                    {tab === 'ACCEPTED' ? (
                      <View style={styles.openJobRow}>
                        <View style={styles.openJobPill}>
                          <Ionicons
                            name="open-outline"
                            size={12}
                            color={PINK}
                          />
                          <Text style={styles.openJobText}>View job detail</Text>
                        </View>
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

  // Tap target for "back to jobs" — arrow + label sit on one row,
  // same family as the business edit-profile header. Pink so the
  // affordance reads as interactive without an extra outline.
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
  title: {
    fontSize: isWeb ? 28 : 22,
    fontWeight: '900',
    color: '#100525',
  },
  subtitle: {
    fontSize: 13,
    color: '#6B7280',
    lineHeight: 19,
    fontWeight: '600',
  },

  // Tabs row — separate sizing per platform.
  // WEB: content-sized pills in a clean horizontal row, roomy
  //   padding, slightly bigger gap between icon + label so the
  //   pill reads like a proper button.
  // MOBILE: tight 4-up grid via flex:1, smaller font + padding so
  //   all 4 tabs (Pending / In progress / Completed / Rejected)
  //   fit a phone width.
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
  tabActive: {
    backgroundColor: PINK,
    borderColor: PINK,
  },
  tabText: {
    fontSize: isWeb ? 12.5 : 9.5,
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
  jobTitle: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '900',
    color: '#100525',
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: { fontSize: 11, fontWeight: '900', color: '#100525' },
  pendingBadge: { backgroundColor: '#FFF3CD' },
  progressBadge: { backgroundColor: '#DFF8E8' },
  completedBadge: { backgroundColor: '#FFE4F0' },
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

  // ACCEPTED ("in progress") card variant — softer pink wash + green
  // accent border + gold-strip header so the student instantly reads
  // "you got this one". COMPLETED gets the soft pink wash without
  // the gold strip.
  cardInProgress: {
    backgroundColor: '#F2FBF5',
    borderColor: '#A8E0BD',
    shadowColor: '#1F9D55',
    shadowOpacity: 0.1,
    shadowRadius: 12,
  },
  cardCompleted: {
    backgroundColor: '#F4F7FF',
    borderColor: '#B7CDFE',
    shadowColor: '#3A66B5',
    shadowOpacity: 0.08,
  },
  acceptedStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFF6D9',
    borderColor: '#E0B344',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignSelf: 'flex-start',
  },
  acceptedStripText: {
    color: '#7A4A00',
    fontWeight: '900',
    fontSize: 11,
  },
  openJobRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  openJobPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: PINK_BORDER,
  },
  openJobText: { fontSize: 11, color: PINK, fontWeight: '900' },

  empty: {
    padding: 26,
    alignItems: 'center',
    gap: 8,
  },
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
  retryButton: {
    marginTop: 6,
    paddingHorizontal: 18,
    height: 42,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  browseButton: {
    marginTop: 6,
    paddingHorizontal: 18,
    height: 42,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  browseText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
});
