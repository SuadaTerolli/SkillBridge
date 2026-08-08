/**
 * /admin/users/[role]/[id]/jobs
 *
 * Dedicated job-history page for a single user, opened from the
 * "View job history" button on the admin user-detail page. Lists
 * every accepted / completed job tied to this user with a filter
 * chip row (All / In progress / Completed) at the top.
 *
 * Data source:
 *   GET /api/jobs/user/{type}/{id}/history
 *
 * Backed by JobService.getUserJobHistory which returns every job
 * the user was ACCEPTED for that is currently IN_PROGRESS or
 * COMPLETED.
 */

import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { RequireAdminPermission } from '@/lib/adminAuth';
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';
const PINK = '#FF0A6C';

type UserRole = 'student' | 'business' | 'other_user' | 'admin';

type HistoryJob = {
  id: string;
  title: string;
  businessName?: string | null;
  location?: string | null;
  status?: string | null;
  deadline?: string | null;
  completedAt?: string | null;
  startedAt?: string | null;
};

type FilterKey = 'ALL' | 'IN_PROGRESS' | 'COMPLETED';

export default function AdminUserJobHistoryPage() {
  return (
    <RequireAdminPermission permission="VIEW_STATISTICS">
      <Inner />
    </RequireAdminPermission>
  );
}

function Inner() {
  const { role, id } = useLocalSearchParams<{ role: UserRole; id: string }>();

  const [jobs, setJobs] = useState<HistoryJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>('ALL');

  useEffect(() => {
    if (!role || !id) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const token = await getAccessToken();
        if (!token) {
          setError('Not signed in');
          return;
        }
        // student / business / other_user — backend route is the same shape
        const typeSegment =
          role === 'business' ? 'business'
          : role === 'other_user' ? 'other_user'
          : 'student';
        const res = await fetch(
          `${API_BASE_URL}/api/jobs/user/${typeSegment}/${id}/history`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(text || `HTTP ${res.status}`);
        }
        const rows = await res.json();
        if (!cancelled) {
          setJobs(Array.isArray(rows) ? rows : []);
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Could not load history');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [role, id]);

  // Counts per status — used inline on the filter chips so the
  // admin can see "In progress (3)" / "Completed (8)" at a glance
  // without scrolling the list.
  const counts = useMemo(() => ({
    ALL: jobs.length,
    IN_PROGRESS: jobs.filter((j) => j.status === 'IN_PROGRESS').length,
    COMPLETED: jobs.filter((j) => j.status === 'COMPLETED').length,
  }), [jobs]);

  const filtered = useMemo(() => {
    if (filter === 'ALL') return jobs;
    return jobs.filter((j) => j.status === filter);
  }, [jobs, filter]);

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => [
            styles.backBtn,
            pressed && { opacity: 0.85 },
          ]}
          accessibilityLabel="Back to user profile"
        >
          <Ionicons name="chevron-back" size={18} color={PINK} />
          <Text style={styles.backBtnText}>Back</Text>
        </Pressable>
        <Text style={styles.title}>Job history</Text>
      </View>

      {/* Filter chip row — All / In progress / Completed with live
          counts in each label. Mirrors the chip pattern used elsewhere
          on the admin pages so the page reads as part of the same
          family. */}
      <View style={styles.chipRow}>
        {(
          [
            { key: 'ALL', label: 'All' },
            { key: 'IN_PROGRESS', label: 'In progress' },
            { key: 'COMPLETED', label: 'Completed' },
          ] as { key: FilterKey; label: string }[]
        ).map((c) => {
          const active = filter === c.key;
          return (
            <Pressable
              key={c.key}
              onPress={() => setFilter(c.key)}
              style={({ pressed }) => [
                styles.chip,
                active && styles.chipActive,
                pressed && { opacity: 0.9 },
              ]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {c.label} ({counts[c.key]})
              </Text>
            </Pressable>
          );
        })}
      </View>

      {loading ? (
        <View style={styles.empty}>
          <ActivityIndicator color={PINK} size="large" />
          <Text style={styles.emptyText}>Loading history…</Text>
        </View>
      ) : error ? (
        <View style={styles.empty}>
          <Ionicons name="alert-circle-outline" size={36} color="#D80000" />
          <Text style={styles.emptyText}>{error}</Text>
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="briefcase-outline" size={36} color={PINK} />
          <Text style={styles.emptyText}>
            {filter === 'ALL'
              ? 'This user has no accepted or completed jobs yet.'
              : filter === 'IN_PROGRESS'
                ? 'No in-progress jobs.'
                : 'No completed jobs.'}
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {filtered.map((job) => (
            <View key={job.id} style={styles.row}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {job.title || 'Untitled job'}
                </Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {job.businessName || '—'}
                  {job.location ? ` · ${job.location}` : ''}
                </Text>
                {job.deadline ? (
                  <Text style={styles.rowDim}>
                    Deadline {formatDate(job.deadline)}
                  </Text>
                ) : null}
                {job.completedAt ? (
                  <Text style={styles.rowDim}>
                    Completed {formatDate(job.completedAt)}
                  </Text>
                ) : null}
              </View>
              <View
                style={[
                  styles.statusChip,
                  job.status === 'COMPLETED'
                    ? styles.statusChipDone
                    : styles.statusChipLive,
                ]}
              >
                <Text style={styles.statusChipText}>
                  {String(job.status || '').replace('_', ' ')}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

function formatDate(value: string) {
  try {
    const d = new Date(value);
    if (isNaN(d.getTime())) return value;
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return value;
  }
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFF7FB' },
  content: {
    padding: isWeb ? 28 : 16,
    paddingBottom: 60,
    gap: 16,
  },

  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  backBtnText: { color: PINK, fontWeight: '900', fontSize: 12 },
  title: {
    fontSize: 24,
    fontWeight: '900',
    color: '#100525',
  },

  chipRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  chipActive: {
    backgroundColor: PINK,
    borderColor: PINK,
  },
  chipText: {
    color: '#100525',
    fontWeight: '800',
    fontSize: 12.5,
  },
  chipTextActive: { color: '#FFFFFF' },

  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingVertical: 56,
  },
  emptyText: {
    color: '#6B7280',
    fontSize: 13.5,
    textAlign: 'center',
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#100525',
  },
  rowMeta: { fontSize: 12, color: '#374151' },
  rowDim: { fontSize: 11, color: '#9CA3AF' },

  statusChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusChipLive: { backgroundColor: '#FFF0F6' },
  statusChipDone: { backgroundColor: '#E8F9EF' },
  statusChipText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#100525',
  },
});
