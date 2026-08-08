/**
 * /business/search/job-history?userId=<uuid>&userType=<student|other_user>&userName=<…>
 *
 * Business-side "Job history" page for a worker. Fetches
 * `GET /api/jobs/user/{type}/{id}/history` which returns every job
 * the worker was ACCEPTED for that is currently IN_PROGRESS or
 * COMPLETED (across every business, not just the calling one). Used
 * to vet a candidate before sending a job request.
 *
 * Two tabs (In progress / Completed) mirror the business's own job
 * list filters. Tapping a card jumps to the business's own job
 * detail page if the row belongs to them, otherwise we just keep
 * it informational (no nav).
 */
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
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

type Job = {
  id: string;
  businessId?: string | null;
  businessName?: string | null;
  title: string;
  status: string;
  location?: string | null;
  isRemote?: boolean;
  wageAmount?: number | null;
  wageType?: string | null;
  currency?: string | null;
  deadline?: string | null;
  createdAt: string;
};

const TABS = [
  { key: 'IN_PROGRESS', label: 'In progress', icon: 'play-circle-outline' },
  { key: 'COMPLETED', label: 'Completed', icon: 'checkmark-done-outline' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

function formatDate(date: string | null | undefined): string {
  if (!date) return '';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString();
}

export default function BusinessJobHistoryScreen() {
  const params = useLocalSearchParams<{
    userId?: string;
    userType?: string;
    userName?: string;
  }>();
  const userId = String(params.userId ?? '');
  const userType = String(params.userType ?? 'student').toLowerCase();
  const userName = String(params.userName ?? 'this worker');

  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>('IN_PROGRESS');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    if (!userId) {
      setError('Missing worker id.');
      setLoading(false);
      return;
    }
    try {
      const token = await getAccessToken();
      const res = await fetch(
        `${API_URL}/api/jobs/user/${encodeURIComponent(userType)}/${encodeURIComponent(userId)}/history?_=${Date.now()}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          cache: 'no-store' as any,
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setJobs(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message ?? 'Could not load job history.');
      setJobs([]);
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      load();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userId, userType]),
  );

  const counts = useMemo(() => {
    const c: Record<TabKey, number> = { IN_PROGRESS: 0, COMPLETED: 0 };
    for (const j of jobs) {
      if (j.status === 'IN_PROGRESS') c.IN_PROGRESS += 1;
      else if (j.status === 'COMPLETED') c.COMPLETED += 1;
    }
    return c;
  }, [jobs]);

  const visible = useMemo(
    () => jobs.filter((j) => j.status === tab),
    [jobs, tab],
  );

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.pageInner}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backRow}
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={20} color={PINK} />
          <Text style={styles.backRowText}>Back</Text>
        </Pressable>

        <View style={styles.headerStrip}>
          <View style={styles.headerChip}>
            <Ionicons name="time-outline" size={12} color={PINK} />
            <Text style={styles.headerChipText}>Job history</Text>
          </View>
          <Text style={styles.title} numberOfLines={2}>
            {userName}'s job history
          </Text>
          <Text style={styles.subtitle}>
            Every job they've been assigned to, across every business —
            both ongoing work and finished work. Use this to assess fit
            before sending a job request.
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
              <Text style={styles.emptyTitle}>Couldn't load history</Text>
              <Text style={styles.emptyText}>{error}</Text>
              <Pressable style={styles.actionButton} onPress={load}>
                <Text style={styles.actionText}>Try again</Text>
              </Pressable>
            </View>
          ) : visible.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons
                name={
                  tab === 'IN_PROGRESS'
                    ? 'play-circle-outline'
                    : 'checkmark-done-outline'
                }
                size={32}
                color={PINK}
              />
              <Text style={styles.emptyTitle}>
                {tab === 'IN_PROGRESS' && 'Nothing in progress'}
                {tab === 'COMPLETED' && 'Nothing completed yet'}
              </Text>
              <Text style={styles.emptyText}>
                {tab === 'IN_PROGRESS' &&
                  "This worker isn't currently assigned to any job."}
                {tab === 'COMPLETED' &&
                  "This worker doesn't have any completed jobs yet — they may be new on the platform."}
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {visible.map((j) => (
                <View key={j.id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <Text style={styles.jobTitle} numberOfLines={2}>
                      {j.title}
                    </Text>
                    <View
                      style={[
                        styles.badge,
                        j.status === 'IN_PROGRESS'
                          ? styles.progressBadge
                          : styles.completedBadge,
                      ]}
                    >
                      <Text style={styles.badgeText}>
                        {TABS.find((t) => t.key === tab)!.label}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.metaRow}>
                    {j.businessName ? (
                      <View style={styles.metaPill}>
                        <Ionicons
                          name="business-outline"
                          size={11}
                          color="#6B7280"
                        />
                        <Text style={styles.metaPillText}>{j.businessName}</Text>
                      </View>
                    ) : null}
                    {j.location || j.isRemote ? (
                      <View style={styles.metaPill}>
                        <Ionicons
                          name="location-outline"
                          size={11}
                          color="#6B7280"
                        />
                        <Text style={styles.metaPillText}>
                          {j.isRemote ? 'Remote' : j.location}
                        </Text>
                      </View>
                    ) : null}
                    <View style={styles.metaPill}>
                      <Ionicons
                        name="calendar-outline"
                        size={11}
                        color="#6B7280"
                      />
                      <Text style={styles.metaPillText}>
                        Posted {formatDate(j.createdAt)}
                      </Text>
                    </View>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFF7FB' },
  content: { padding: isWeb ? 28 : 14, paddingBottom: 100, alignItems: 'center' },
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
  subtitle: { fontSize: 13, color: '#6B7280', lineHeight: 19, fontWeight: '600' },
  tabRow: { flexDirection: 'row', gap: isWeb ? 10 : 4, flexWrap: 'nowrap' },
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
  tabText: { fontSize: isWeb ? 12.5 : 10, fontWeight: '900', color: PINK, textAlign: 'center' },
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
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  jobTitle: { flex: 1, fontSize: 14.5, fontWeight: '900', color: '#100525' },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '900', color: '#100525' },
  progressBadge: { backgroundColor: '#FFF3CD' },
  completedBadge: { backgroundColor: '#FFE4F0' },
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
