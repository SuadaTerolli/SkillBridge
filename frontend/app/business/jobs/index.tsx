/**
 * Business-side "My jobs" landing page.
 *
 * Lists every job posted by the logged-in business, newest first,
 * grouped by status with status-filter tabs at the top. Each card
 * exposes the relevant action inline so the business doesn't have to
 * navigate into the detail page just to advance the workflow:
 *   OPEN          → "View applicants" (pink) + "Cancel" ghost
 *   IN_PROGRESS   → "Mark as completed" (pink) + a hint of who's
 *                   assigned to the job
 *   COMPLETED     → "Review worker" pill deep-linking to their profile
 *                   (where the existing review modal lives)
 *   CANCELLED     → soft note explaining the listing is closed
 *
 * The page is designed to be resilient: if /api/jobs/my-jobs errors,
 * we DO show an inline error banner with the message so the user can
 * see what went wrong (instead of staring at a silent empty list).
 */
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import {
  getRecentJobs,
  reconcileRecentJobs,
} from '@/lib/recentJobsBus';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;
const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

type Job = {
  id: string;
  title: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | string;
  createdAt: string;
  location?: string | null;
  isRemote?: boolean | null;
  wageAmount?: number | null;
  wageType?: string | null;
  currency?: string | null;
  deadline?: string | null;
  applicantCount?: number | null;
  assignedUserId?: string | null;
  assignedUserType?: string | null;
  assignedUserFirstName?: string | null;
  assignedUserLastName?: string | null;
  businessLogoUrl?: string | null;
};

const STATUS_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'OPEN', label: 'Open' },
  { key: 'IN_PROGRESS', label: 'In progress' },
  { key: 'COMPLETED', label: 'Completed' },
  { key: 'CANCELLED', label: 'Cancelled' },
] as const;
type StatusFilter = (typeof STATUS_TABS)[number]['key'];

export default function BusinessJobsScreen() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);

  const { fresh } = useLocalSearchParams<{ fresh?: string }>();

  // Single source of truth for refetches: useFocusEffect handles both
  // mount and "navigate back to this screen", and the `fresh` param
  // forces a refetch from the post-job page right after a successful
  // POST. No third useEffect — the previous version fired loadJobs
  // three times in a row which made the first paint feel slow.
  useFocusEffect(
    useCallback(() => {
      loadJobs();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  useEffect(() => {
    if (fresh) loadJobs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh]);

  const loadJobs = async () => {
    try {
      if (!hasLoaded) setLoading(true);
      setLoadError(null);

      // Surface any locally-cached recent jobs first so the user sees
      // the just-posted job IMMEDIATELY while the network request
      // resolves.
      const recent = getRecentJobs() as Job[];
      if (recent.length > 0) {
        setJobs((prev) => mergeUnique(recent, prev));
      }

      const token = await getAccessToken();
      const cacheBuster = Date.now();
      const response = await fetch(
        `${API_URL}/api/jobs/my-jobs?_=${cacheBuster}`,
        {
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'Cache-Control': 'no-cache',
          },
          cache: 'no-store' as any,
        },
      );

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        let detail = body;
        try {
          const parsed = body ? JSON.parse(body) : null;
          detail = parsed?.message || parsed?.hint || parsed?.error || body;
        } catch {
          /* keep raw body */
        }
        throw new Error(
          detail || `Failed to load jobs (HTTP ${response.status})`,
        );
      }

      const data: Job[] = await response.json();
      console.log('[my-jobs] Server returned', data.length, 'job(s)');
      reconcileRecentJobs(data.map((j) => j.id));
      // Merge: trust the server's order (newest first), then add any
      // local-only recent jobs not yet in the response.
      const merged = mergeUnique(data, getRecentJobs() as Job[]);
      setJobs(merged);
    } catch (error: any) {
      console.log('Jobs error:', error);
      const msg =
        (error && error.message) ||
        "We couldn't load your jobs. Please try again.";
      setLoadError(msg);
      // Keep any locally-cached recent jobs visible — even if the
      // network failed, the user still sees the job they just posted.
      const recent = getRecentJobs() as Job[];
      if (!hasLoaded && recent.length === 0) {
        setJobs([]);
      }
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  };

  function mergeUnique(first: Job[], second: Job[]): Job[] {
    const out: Job[] = [];
    const seen = new Set<string>();
    for (const j of first) {
      if (!seen.has(j.id)) { out.push(j); seen.add(j.id); }
    }
    for (const j of second) {
      if (!seen.has(j.id)) { out.push(j); seen.add(j.id); }
    }
    return out;
  }

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = {
      ALL: jobs.length,
      OPEN: 0,
      IN_PROGRESS: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    };
    for (const j of jobs) {
      if (j.status === 'OPEN') c.OPEN += 1;
      else if (j.status === 'IN_PROGRESS') c.IN_PROGRESS += 1;
      else if (j.status === 'COMPLETED') c.COMPLETED += 1;
      else if (j.status === 'CANCELLED') c.CANCELLED += 1;
    }
    return c;
  }, [jobs]);

  const filteredJobs = useMemo(
    () =>
      statusFilter === 'ALL'
        ? jobs
        : jobs.filter((j) => j.status === statusFilter),
    [jobs, statusFilter],
  );

  const activeTab = STATUS_TABS.find((t) => t.key === statusFilter)!;

  // ────────── Inline actions ──────────

  // DELETE /api/jobs/{id} — fully removes a job that the business
  // never used (still OPEN, no applicants). The backend forbids
  // deleting in-progress/completed jobs to preserve history, so this
  // button is only rendered on a clean OPEN row with 0 applicants.
  const deleteJob = async (job: Job) => {
    const ok = await prettyAlert({
      title: 'Delete this job?',
      message:
        'The listing will be permanently removed. You can\'t undo this. '
        + '(Use Cancel instead if you want to keep it on record.)',
      kind: 'warning',
      confirm: true,
      okText: 'Delete',
      cancelText: 'Keep',
    });
    if (!ok) return;
    try {
      setBusyJobId(job.id);
      const token = await getAccessToken();
      const res = await fetch(`${API_URL}/api/jobs/${job.id}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok && res.status !== 204) {
        const txt = await res.text().catch(() => '');
        let detail = txt;
        try { detail = JSON.parse(txt).message || txt; } catch { /* keep */ }
        throw new Error(detail || `HTTP ${res.status}`);
      }
      await prettyAlert({
        title: 'Job deleted',
        message: 'The listing has been removed.',
        kind: 'success',
      });
      loadJobs();
    } catch (err: any) {
      prettyAlert({
        title: "Couldn't delete job",
        message: err?.message || 'Please try again.',
        kind: 'error',
      });
    } finally {
      setBusyJobId(null);
    }
  };

  // PATCH /api/jobs/{id}/status — handles the OPEN → CANCELLED and
  // IN_PROGRESS → COMPLETED transitions inline from the card.
  const patchStatus = async (
    job: Job,
    nextStatus: 'cancelled' | 'completed',
    confirmTitle: string,
    confirmMessage: string,
    okText: string,
  ) => {
    const ok = await prettyAlert({
      title: confirmTitle,
      message: confirmMessage,
      kind: nextStatus === 'cancelled' ? 'warning' : 'info',
      confirm: true,
      okText,
      cancelText: 'Cancel',
    });
    if (!ok) return;

    try {
      setBusyJobId(job.id);
      const token = await getAccessToken();
      const body: Record<string, unknown> = { status: nextStatus };
      if (nextStatus === 'completed' && job.assignedUserId && job.assignedUserType) {
        // The backend will reuse the assigned user already stamped on
        // the entity, but we send them too for older deploys.
        body.assignedUserId = job.assignedUserId;
        body.assignedUserType = job.assignedUserType.toLowerCase();
      }
      const res = await fetch(`${API_URL}/api/jobs/${job.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        let detail = txt;
        try { detail = JSON.parse(txt).message || txt; } catch { /* keep */ }
        throw new Error(detail || `HTTP ${res.status}`);
      }
      await prettyAlert({
        title:
          nextStatus === 'completed'
            ? 'Job marked as completed'
            : 'Job cancelled',
        message:
          nextStatus === 'completed'
            ? 'You and the worker can now review each other.'
            : 'The listing is closed.',
        kind: 'success',
      });
      loadJobs();
    } catch (error: any) {
      prettyAlert({
        title:
          nextStatus === 'completed'
            ? "Couldn't mark as completed"
            : "Couldn't cancel job",
        message:
          (error && error.message) ||
          'Please try again in a moment.',
        kind: 'error',
      });
    } finally {
      setBusyJobId(null);
    }
  };

  // ────────── Render ──────────

  if (loading && !hasLoaded) {
    return (
      <View style={styles.container}>
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={PINK} />
        </View>
      </View>
    );
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.pageInner}>
        {/* HEADER STRIP */}
        <View style={styles.headerStrip}>
          <View style={styles.headerChip}>
            <Ionicons name="briefcase-outline" size={12} color={PINK} />
            <Text style={styles.headerChipText}>My listings</Text>
          </View>
          <View style={styles.titleRow}>
            <Text style={styles.title}>My jobs</Text>
            <View style={styles.titleActionRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.requestsButton,
                  pressed && { opacity: 0.85 },
                ]}
                onPress={() =>
                  router.push('/business/jobs/applications' as any)
                }
              >
                <Ionicons name="document-text-outline" size={14} color={PINK} />
                <Text style={styles.requestsButtonText}>Applications</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.requestsButton,
                  pressed && { opacity: 0.85 },
                ]}
                onPress={() => router.push('/business/jobs/requests' as any)}
              >
                <Ionicons name="send-outline" size={14} color={PINK} />
                <Text style={styles.requestsButtonText}>Sent requests</Text>
              </Pressable>
              <Pressable
                style={styles.postButton}
                onPress={() => router.push('/business/jobs/post' as any)}
              >
                <Ionicons name="add" size={16} color="#FFFFFF" />
                <Text style={styles.postButtonText}>Post new job</Text>
              </Pressable>
            </View>
          </View>
          <Text style={styles.subtitle}>
            Every job you've posted lives here. Use the buttons on each card
            to view applicants, mark a job as completed, or review the worker.
          </Text>
        </View>

        {/* INLINE ERROR BANNER — only when loading actually failed. */}
        {loadError ? (
          <View style={styles.errorBanner}>
            <View style={styles.errorBannerIcon}>
              <Ionicons name="alert-circle" size={18} color="#D80000" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.errorBannerTitle}>
                Couldn't refresh your job list
              </Text>
              <Text style={styles.errorBannerText} numberOfLines={3}>
                {loadError}
              </Text>
            </View>
            <Pressable style={styles.errorBannerRetry} onPress={loadJobs}>
              <Ionicons name="reload" size={13} color="#FFFFFF" />
              <Text style={styles.errorBannerRetryText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {/* STATUS TABS */}
        <View style={styles.tabRow}>
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <Pressable
                key={tab.key}
                style={[styles.tab, active && styles.tabActive]}
                onPress={() => setStatusFilter(tab.key)}
              >
                <Text
                  style={[styles.tabText, active && styles.tabTextActive]}
                  numberOfLines={1}
                >
                  {tab.label} ({counts[tab.key]})
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Hint banner — tells the user the list is just a glance and
            every action (view applicants, assign, mark complete,
            delete) lives inside the detail page. Sits above the list
            section so it's the first thing they see. */}
        <View style={styles.clickHint}>
          <Ionicons name="information-circle-outline" size={14} color={PINK} />
          <Text style={styles.clickHintText}>
            Tap a job to see its full details and take actions on it —
            view applicants, assign a worker, cancel, mark as completed,
            review or delete it.
          </Text>
        </View>

        {/* LIST SECTION */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionIconBox}>
              <Ionicons name="list-outline" size={15} color={PINK} />
            </View>
            <Text style={styles.sectionTitle}>
              {jobs.length === 0
                ? 'No jobs yet'
                : statusFilter === 'ALL'
                ? `All your jobs (${jobs.length})`
                : `${activeTab.label} jobs (${filteredJobs.length})`}
            </Text>
          </View>

          {jobs.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="briefcase-outline" size={32} color={PINK} />
              <Text style={styles.emptyTitle}>No jobs posted yet</Text>
              <Text style={styles.emptyText}>
                Post your first job to start finding the right worker.
                Applications and requests will appear here.
              </Text>
              <Pressable
                style={({ pressed }) => [
                  styles.emptyButton,
                  pressed && { opacity: 0.88 },
                ]}
                onPress={() => router.push('/business/jobs/post' as any)}
              >
                <Text style={styles.emptyButtonText}>Post your first job</Text>
              </Pressable>
            </View>
          ) : filteredJobs.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="filter-outline" size={28} color={PINK} />
              <Text style={styles.emptyTitle}>
                No {activeTab.label.toLowerCase()} jobs
              </Text>
              <Text style={styles.emptyText}>
                Nothing matches this filter yet. Switch to a different tab to
                see other jobs.
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {filteredJobs.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  onOpenDetail={() =>
                    router.push(`/business/jobs/${job.id}` as any)
                  }
                />
              ))}
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

// ────────── card ──────────

function JobCard({
  job,
  onOpenDetail,
}: {
  job: Job;
  onOpenDetail: () => void;
}) {
  const assignedName =
    [job.assignedUserFirstName, job.assignedUserLastName]
      .filter(Boolean)
      .join(' ')
      .trim() || null;

  return (
    <Pressable
      style={({ pressed }) => [
        styles.card,
        pressed && { transform: [{ scale: 0.997 }], opacity: 0.96 },
      ]}
      onPress={onOpenDetail}
    >
      <View style={styles.cardTop}>
        <Text style={styles.jobTitle} numberOfLines={2}>
          {job.title}
        </Text>
        <StatusBadge status={job.status} />
      </View>

      {/* Meta row — pills that fit on one line on web, wrap on mobile. */}
      <View style={styles.metaRow}>
        <MetaPill icon="people-outline" text={`${job.applicantCount ?? 0} applicants`} />
        {job.location ? (
          <MetaPill
            icon="location-outline"
            text={job.isRemote ? 'Remote' : job.location}
          />
        ) : null}
        {(job.wageAmount !== null && job.wageAmount !== undefined) ? (
          <MetaPill
            icon="cash-outline"
            text={`${job.wageAmount} ${job.currency || 'EUR'}${
              job.wageType ? ` / ${formatText(job.wageType)}` : ''
            }`}
          />
        ) : null}
        <MetaPill
          icon="calendar-outline"
          text={`Posted ${formatDate(job.createdAt)}`}
        />
      </View>

      {/* Assigned worker hint — visible while the job is in progress or
          already completed so the business sees the relationship at a
          glance from the list. */}
      {(job.status === 'IN_PROGRESS' || job.status === 'COMPLETED') &&
      assignedName ? (
        <View style={styles.assignedHint}>
          <View style={styles.assignedAvatar}>
            <Text style={styles.assignedInitials}>
              {assignedName
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((p) => p[0]?.toUpperCase() ?? '')
                .join('')}
            </Text>
          </View>
          <Text style={styles.assignedText}>
            {job.status === 'COMPLETED' ? 'Completed by' : 'Assigned to'}{' '}
            <Text style={styles.assignedName}>{assignedName}</Text>
          </Text>
        </View>
      ) : null}

      {/* Per user request the list is now CLICK-ONLY — no inline
         action buttons. The whole card is one big Pressable; tapping
         it opens the job detail page where every action (view
         applicants, assign, cancel, complete, delete, review) lives. */}
    </Pressable>
  );
}

function StatusBadge({ status }: { status: string }) {
  return (
    <View style={[styles.badge, getStatusStyle(status)]}>
      <Text style={styles.badgeText}>{formatText(status)}</Text>
    </View>
  );
}

function MetaPill({
  icon,
  text,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
}) {
  return (
    <View style={styles.metaPill}>
      <Ionicons name={icon} size={11} color="#6B7280" />
      <Text style={styles.metaPillText} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

function formatText(text: string) {
  return text
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatDate(date: string | null | undefined) {
  if (!date) return '—';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return String(date);
  return parsed.toLocaleDateString();
}

function getStatusStyle(status: string) {
  switch (status) {
    case 'OPEN':
      return styles.openBadge;
    case 'IN_PROGRESS':
      return styles.progressBadge;
    case 'COMPLETED':
      return styles.completedBadge;
    case 'CANCELLED':
      return styles.cancelledBadge;
    default:
      return styles.openBadge;
  }
}

// ────────────────────────────── styles ──────────────────────────────

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFF7FB' },
  content: {
    padding: isWeb ? 28 : 14,
    paddingBottom: 100,
    alignItems: 'center',
  },
  pageInner: {
    width: '100%',
    maxWidth: 1100,
    gap: 14,
  },
  loadingBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { flex: 1, backgroundColor: '#FFF7FB' },

  /* Header strip */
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
  titleRow: {
    flexDirection: isWeb ? 'row' : 'column',
    alignItems: isWeb ? 'center' : 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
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
  postButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: PINK,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  postButtonText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },
  titleActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  requestsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: PINK,
  },
  requestsButtonText: { color: PINK, fontWeight: '900', fontSize: 12.5 },

  /* Error banner */
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFE5E5',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#FFCDCD',
  },
  errorBannerIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FFF5F5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBannerTitle: { color: '#9F1414', fontWeight: '900', fontSize: 13 },
  errorBannerText: {
    color: '#9F1414',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  errorBannerRetry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#D80000',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  errorBannerRetryText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 11.5,
  },

  // Pink-tinted "click a job" hint that sits above the list section.
  clickHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  clickHintText: {
    flex: 1,
    color: '#100525',
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 18,
  },

  /* Status tabs
     Five buttons (All / Open / In progress / Completed / Cancelled)
     used to all fit on ONE row on mobile with flexBasis: 18% — but
     once we added the counts in parentheses, labels like "In
     progress (5)" got clipped with "…". On mobile we now let the
     row wrap to TWO lines (3 on top, 2 below) by giving each tab a
     larger basis (~30%), which is more legible than shrinking the
     font any further. Web keeps the single-row layout. */
  tabRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: isWeb ? 8 : 6,
  },
  tab: {
    flexGrow: 1,
    // 30% basis on mobile lets 3 tabs share the first row cleanly
    // and the remaining 2 take the second row (each then grows to
    // ~half). Web stays content-sized.
    flexBasis: isWeb ? undefined : '30%',
    paddingVertical: isWeb ? 9 : 8,
    paddingHorizontal: isWeb ? 14 : 8,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: { backgroundColor: PINK, borderColor: PINK },
  tabText: {
    // Slightly larger than the previous 10 because we're no longer
    // squeezing everything onto one line — readability matters more
    // than width-saving once the row can breathe.
    fontSize: isWeb ? 12.5 : 11,
    fontWeight: '900',
    color: PINK,
    textAlign: 'center',
  },
  tabTextActive: { color: '#FFFFFF' },

  /* Section card */
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 18 : 14,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    shadowColor: PINK,
    shadowOpacity: 0.04,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#FFE9F2',
  },
  sectionIconBox: {
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 14, fontWeight: '900', color: '#100525' },

  /* Card */
  list: { gap: 12 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    gap: 10,
    shadowColor: PINK,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  jobTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '900',
    color: '#100525',
    lineHeight: 20,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  openBadge: { backgroundColor: '#DFF8E8' },
  progressBadge: { backgroundColor: '#FFF3CD' },
  completedBadge: { backgroundColor: '#E6F0FF' },
  cancelledBadge: { backgroundColor: '#FFE5E5' },
  badgeText: { fontSize: 11, fontWeight: '900', color: '#100525' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    maxWidth: '100%',
  },
  metaPillText: { fontSize: 11, color: '#1f2937', fontWeight: '800' },

  /* Assigned hint row */
  assignedHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: PINK_LIGHT,
    borderRadius: 12,
    padding: 8,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  assignedAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assignedInitials: { color: PINK, fontWeight: '900', fontSize: 11 },
  assignedText: { color: '#100525', fontWeight: '700', fontSize: 12.5 },
  assignedName: { color: PINK, fontWeight: '900' },

  /* Actions */
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  primaryBtn: {
    flexGrow: 1,
    flexBasis: isWeb ? '0%' : '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: PINK,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 12.5 },
  ghostBtn: {
    flexGrow: 1,
    flexBasis: isWeb ? '0%' : '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: PINK,
  },
  ghostBtnText: { color: PINK, fontWeight: '900', fontSize: 12.5 },
  dangerGhostBtn: {
    flexGrow: 1,
    flexBasis: isWeb ? '0%' : '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#FFCDCD',
  },
  dangerGhostText: { color: '#D80000', fontWeight: '900', fontSize: 12.5 },
  // Solid-red Delete pill — sits next to the Cancel ghost when the
  // listing is fully clean (OPEN, 0 applicants). Solid fill so it's
  // visually distinct from Cancel and reads as a more destructive
  // action.
  deleteBtn: {
    flexGrow: 1,
    flexBasis: isWeb ? '0%' : '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#B91C1C',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  deleteBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 12.5 },
  btnDisabled: { opacity: 0.6 },

  /* Empty */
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
    maxWidth: 380,
    fontWeight: '700',
  },
  emptyButton: {
    marginTop: 6,
    paddingHorizontal: 18,
    height: 42,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyButtonText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '900',
  },
});
