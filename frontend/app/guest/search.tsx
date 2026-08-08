import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { API_BASE_URL } from '@/lib/api';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

type ProfileKind = 'student' | 'other';

type SearchResult = {
  id: string;
  kind: ProfileKind;
  name: string;
  subtitle: string | null;
  city: string | null;
  avatarUrl: string | null;
  averageStars: number | null;
  reviewCount: number | null;
};

export default function GuestSearch() {
  const [query, setQuery] = useState('');
  const [type, setType] = useState<'all' | ProfileKind>('all');
  const [students, setStudents] = useState<SearchResult[]>([]);
  const [others, setOthers] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Re-fetch when search query changes (server-side filter for performance).
  useEffect(() => {
    const id = setTimeout(load, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const q = query.trim();
      const qs = q ? `?search=${encodeURIComponent(q)}` : '';
      const [studentsRes, othersRes] = await Promise.all([
        fetch(`${API_URL}/api/students/public${qs}`).catch(() => null),
        fetch(`${API_URL}/api/other-users/public${qs}`).catch(() => null),
      ]);

      const newStudents: SearchResult[] = [];
      if (studentsRes && studentsRes.ok) {
        const data = await studentsRes.json();
        for (const s of data) {
          newStudents.push({
            id: s.id,
            kind: 'student',
            name: `${s.firstName ?? ''} ${s.lastName ?? ''}`.trim() || 'Student',
            subtitle: s.universityName || s.fieldOfStudy || null,
            city: s.city || s.country || null,
            avatarUrl: s.avatarUrl || null,
            averageStars: s.averageStars ?? null,
            reviewCount: s.reviewCount ?? 0,
          });
        }
      }

      const newOthers: SearchResult[] = [];
      if (othersRes && othersRes.ok) {
        const data = await othersRes.json();
        for (const o of data) {
          newOthers.push({
            id: o.id,
            kind: 'other',
            name: `${o.firstName ?? ''} ${o.lastName ?? ''}`.trim() || 'User',
            subtitle: o.occupation || null,
            city: o.city || o.country || null,
            avatarUrl: o.avatarUrl || null,
            averageStars: o.averageStars ?? null,
            reviewCount: o.reviewCount ?? 0,
          });
        }
      }

      setStudents(newStudents);
      setOthers(newOthers);
    } catch (err: any) {
      setError(err?.message || 'Could not load profiles.');
    } finally {
      setLoading(false);
    }
  };

  const visible = useMemo(() => {
    if (type === 'student') return students;
    if (type === 'other') return others;
    return [...students, ...others];
  }, [type, students, others]);

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.header}>
        <Text style={styles.title}>Search profiles</Text>
        <Text style={styles.subtitle}>
          Search students and other users. Only people who let guests see
          their profile show up here.
        </Text>
      </View>

      <View style={styles.searchCard}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={20} color="#FF0A6C" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search by name, skill, city, occupation..."
            placeholderTextColor="#9CA3AF"
            style={styles.input}
          />
        </View>

        <View style={styles.tabs}>
          <Tab label={`All (${students.length + others.length})`} active={type === 'all'} onPress={() => setType('all')} />
          <Tab label={`Students (${students.length})`} active={type === 'student'} onPress={() => setType('student')} />
          <Tab label={`Other users (${others.length})`} active={type === 'other'} onPress={() => setType('other')} />
        </View>
      </View>

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator color="#FF0A6C" />
        </View>
      ) : error ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>Couldn&apos;t load profiles</Text>
          <Text style={styles.emptyText}>{error}</Text>
          <Pressable style={styles.retryButton} onPress={load}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : visible.length === 0 ? (
        <View style={styles.emptyBox}>
          <View style={styles.emptyIcon}>
            <Ionicons name="people-outline" size={34} color="#FF0A6C" />
          </View>
          <Text style={styles.emptyTitle}>No profiles match.</Text>
          <Text style={styles.emptyText}>
            Try a different search, or sign in to see private profiles.
          </Text>
        </View>
      ) : (
        <View style={styles.grid}>
          {visible.map((p) => (
            <Pressable
              key={`${p.kind}-${p.id}`}
              style={styles.profileCard}
              onPress={() => {
                // Public profile detail page is the same /api/.../{id}/public
                // endpoint we already render in the role detail pages — but
                // we don't have a guest-only profile detail screen yet, so
                // route guests to sign-in for the full view.
                router.push('/auth/sign-in');
              }}
            >
              {p.avatarUrl ? (
                <Image source={{ uri: p.avatarUrl }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarPlaceholder]}>
                  <Ionicons
                    name={p.kind === 'student' ? 'school-outline' : 'person-outline'}
                    size={26}
                    color="#FF0A6C"
                  />
                </View>
              )}

              <Text style={styles.cardName} numberOfLines={1}>
                {p.name}
              </Text>

              <View style={styles.kindBadge}>
                <Text style={styles.kindBadgeText}>
                  {p.kind === 'student' ? 'Student' : 'Other user'}
                </Text>
              </View>

              {!!p.subtitle && (
                <Text style={styles.cardSubtitle} numberOfLines={1}>
                  {p.subtitle}
                </Text>
              )}

              {!!p.city && (
                <View style={styles.cityRow}>
                  <Ionicons name="location-outline" size={13} color="#9CA3AF" />
                  <Text style={styles.cityText} numberOfLines={1}>{p.city}</Text>
                </View>
              )}

              {p.averageStars !== null && (
                <View style={styles.starsRow}>
                  <Ionicons name="star" size={13} color="#FFB800" />
                  <Text style={styles.starsText}>
                    {p.averageStars ? p.averageStars.toFixed(1) : '0.0'}
                    <Text style={styles.starsCount}> ({p.reviewCount ?? 0})</Text>
                  </Text>
                </View>
              )}

              <View style={styles.viewMore}>
                <Ionicons name="lock-closed-outline" size={13} color="#FF0A6C" />
                <Text style={styles.viewMoreText}>Sign in for full profile</Text>
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

function Tab({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.tab, active && styles.tabActive]}>
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { padding: isWeb ? 34 : 18, paddingBottom: isWeb ? 40 : 100 },

  header: { marginBottom: 22 },
  title: { fontSize: isWeb ? 34 : 28, fontWeight: '900', color: '#100525' },
  subtitle: {
    fontSize: 15, color: '#6B7280', marginTop: 8,
    maxWidth: 720, lineHeight: 23,
  },

  searchCard: {
    backgroundColor: '#FFFFFF', borderRadius: 24, padding: 16,
    borderWidth: 1, borderColor: '#F1E7EF', marginBottom: 24,
  },
  // Pink-contour filter input — matches the rest of the app's filter
  // strips so every search row reads as a branded surface.
  searchBox: {
    height: 54, backgroundColor: '#FFFFFF', borderRadius: 17,
    borderWidth: 1.5, borderColor: '#FFD8E7',
    paddingHorizontal: 14, flexDirection: 'row',
    alignItems: 'center', gap: 10,
  },
  input: { flex: 1, fontSize: 14, color: '#111827', outlineStyle: 'none' as any },
  tabs: { flexDirection: 'row', gap: 10, marginTop: 14, flexWrap: 'wrap' },
  tab: {
    paddingVertical: 11, paddingHorizontal: 18, borderRadius: 15,
    backgroundColor: '#F3F4F6',
  },
  tabActive: { backgroundColor: '#FF0A6C' },
  tabText: { color: '#6B7280', fontWeight: '800', fontSize: 13 },
  tabTextActive: { color: '#FFFFFF' },

  loadingBox: { paddingVertical: 60, alignItems: 'center' },

  emptyBox: {
    backgroundColor: '#FFFFFF', borderRadius: 26, padding: 32,
    alignItems: 'center', borderWidth: 1, borderColor: '#F1E7EF',
    gap: 10,
  },
  emptyIcon: {
    width: 76, height: 76, borderRadius: 24, backgroundColor: '#FFF0F6',
    alignItems: 'center', justifyContent: 'center', marginBottom: 8,
  },
  emptyTitle: { fontSize: 22, fontWeight: '900', color: '#100525' },
  emptyText: { fontSize: 14, color: '#6B7280', lineHeight: 22, textAlign: 'center' },
  retryButton: {
    marginTop: 6, paddingHorizontal: 18, paddingVertical: 10,
    backgroundColor: '#FF0A6C', borderRadius: 10,
  },
  retryText: { color: '#FFFFFF', fontWeight: '800' },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  profileCard: {
    width: isWeb ? '31.7%' : '100%',
    minWidth: isWeb ? 250 : undefined,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: '#F1E7EF',
    alignItems: 'center',
    gap: 8,
  },
  avatar: {
    width: 76, height: 76, borderRadius: 38,
    backgroundColor: '#FFF0F6',
  },
  avatarPlaceholder: {
    alignItems: 'center', justifyContent: 'center',
  },
  cardName: { fontSize: 16, fontWeight: '900', color: '#100525', marginTop: 4 },
  kindBadge: {
    paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8,
    backgroundColor: '#FFF0F6',
  },
  kindBadgeText: { fontSize: 10, fontWeight: '800', color: '#FF0A6C' },
  cardSubtitle: { fontSize: 12, color: '#6B7280', textAlign: 'center' },
  cityRow: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  cityText: { fontSize: 12, color: '#9CA3AF' },
  starsRow: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  starsText: { fontSize: 12, fontWeight: '800', color: '#100525' },
  starsCount: { fontWeight: '500', color: '#9CA3AF' },
  viewMore: {
    flexDirection: 'row', gap: 5, alignItems: 'center', marginTop: 6,
  },
  viewMoreText: { fontSize: 11, color: '#FF0A6C', fontWeight: '800' },
});
