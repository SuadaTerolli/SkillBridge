import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    FlatList,
    Image,
    Platform,
    Pressable,
    SafeAreaView,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';
// Use the platform-aware base URL from lib/api so the screen actually reaches
// the backend when running on a real phone via Expo Go.
const API_URL = API_BASE_URL;

type Skill = {
  id: number;
  name: string;
};

type Job = {
  id: string;
  businessId: string;
  businessName: string;
  businessLogoUrl: string | null;
  title: string;
  location: string | null;
  isRemote: boolean;
  wageAmount: number;
  wageType: string;
  currency: string | null;
  deadline: string | null;
  status: string;
  requiredSkills: Skill[];
  niceToHaveSkills: Skill[];
  createdAt: string;
};

/** One row from POST /api/recommendations — the backend already ranks
 *  these (OpenAI-powered) and ships a 0–100 matchScore plus a short
 *  explanation per job. We surface both on the card so the student sees
 *  *why* a job was put on top. */
type Recommendation = {
  rank: number;
  job: Job;
  explanation: string | null;
  matchScore: number | null;
};

export default function RecommendationsScreen() {
  // Backed by POST /api/recommendations.
  //
  // On initial load we send `useAi: false` so the backend skips the
  // OpenAI call and returns results in ~50 ms via a Java-only
  // skill-overlap ranker. The user then sees a "Rank with AI" button
  // that re-runs the request with `useAi: true` (3–5 s, but ranked by
  // gpt-4o-mini with natural-language explanations).
  const [items, setItems] = useState<Recommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Recommendations are ALWAYS AI-ranked now — there's no separate
    // "rank with AI" button. Refresh just re-runs the same AI flow.
    loadRecommendedJobs('initial');
  }, []);

  type LoadMode = 'initial' | 'refresh';

  const loadRecommendedJobs = async (mode: LoadMode) => {
    try {
      if (mode === 'initial') setLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      setError('');

      const token = await getAccessToken();
      if (!token) {
        throw new Error('You need to sign in again to see recommendations.');
      }
      const response = await fetch(`${API_URL}/api/recommendations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        // Always ask the backend to use the AI ranker. The Java
        // fallback still kicks in transparently if OpenAI errors out.
        body: JSON.stringify({ useAi: true }),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        let detail = body;
        try {
          const parsed = body ? JSON.parse(body) : null;
          detail = parsed?.message || parsed?.hint || parsed?.error || body;
        } catch { /* keep raw body */ }
        throw new Error(
          detail || `Failed to load recommendations (HTTP ${response.status})`,
        );
      }

      const data: Recommendation[] = await response.json();
      console.log('[recommendations] Got', data?.length ?? 0, 'AI-ranked item(s)');
      setItems(Array.isArray(data) ? data : []);
    } catch (err: any) {
      console.log('Recommendations error:', err);
      setError(
        (err && err.message) ||
          'Could not load recommended jobs. Please try again.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const renderContent = () => {
    if (loading) {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#FF0A6C" />
          <Text style={styles.centerText}>Loading recommendations...</Text>
        </View>
      );
    }

    // Split the empty-list and the error states so the user actually
    // sees what went wrong when the load fails. The empty path still
    // exists for when the backend correctly returns 0 jobs.
    if (error) {
      return (
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={32} color="#D80000" />
          <Text style={[styles.emptyTitle, { color: '#9F1414' }]}>
            Couldn't load recommendations
          </Text>
          <Text style={styles.centerText}>{error}</Text>
          <Pressable
            style={styles.refreshLink}
            onPress={() => loadRecommendedJobs('refresh')}
          >
            <Ionicons name="reload" size={14} color="#FF0A6C" />
            <Text style={styles.refreshLinkText}>Try again</Text>
          </Pressable>
        </View>
      );
    }

    if (items.length === 0) {
      return (
        <View style={styles.center}>
          <Ionicons name="sparkles" size={32} color="#FF0A6C" />
          <Text style={styles.emptyTitle}>The AI hasn't found a match yet</Text>
          <Text style={styles.centerText}>
            Our matchmaker is waiting for fresh jobs that line up with your
            skills. Tap Refresh to look again.
          </Text>
          {/* Upgraded from the small text link to a proper pink pill
              with a spinner while the re-fetch runs. Same shape as
              the jobs-home Refresh button so both empty states feel
              part of the same family. */}
          <Pressable
            style={({ pressed }) => [
              styles.refreshButton,
              pressed && { opacity: 0.85 },
              refreshing && { opacity: 0.7 },
            ]}
            onPress={() => loadRecommendedJobs('refresh')}
            disabled={refreshing}
            accessibilityRole="button"
            accessibilityLabel="Refresh recommendations"
          >
            {refreshing ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="refresh" size={16} color="#FFFFFF" />
            )}
            <Text style={styles.refreshButtonText}>
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </Text>
          </Pressable>
        </View>
      );
    }

    if (isWeb) {
      return (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.webList}
        >
          {items.map((rec) => (
            <JobCard key={rec.job.id} rec={rec} />
          ))}
        </ScrollView>
      );
    }

    return (
      <FlatList
        data={items}
        keyExtractor={(rec) => rec.job.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => <JobCard rec={item} />}
      />
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.page}>
        <View style={styles.headerStrip}>
          {/* AI eyebrow chip → "magical" tone. Recommendations are
              always AI-ranked now (the page used to ship with a
              "Rank with AI" button, but the AI is on by default so
              that button was redundant). */}
          <View style={styles.aiChip}>
            <Ionicons name="sparkles" size={12} color="#FFFFFF" />
            <Text style={styles.aiChipText}>AI matchmaker</Text>
          </View>

          <View style={styles.titleRow}>
            <Text style={styles.title}>
              Hand-picked for you
              <Text style={styles.titleSparkle}>  ✨</Text>
            </Text>

            {!loading ? (
              <View style={styles.actionRow}>
                <Pressable
                  style={[styles.actionBtn, refreshing && { opacity: 0.6 }]}
                  onPress={() => loadRecommendedJobs('refresh')}
                  disabled={refreshing}
                >
                  {refreshing ? (
                    <ActivityIndicator size="small" color="#FF0A6C" />
                  ) : (
                    <Ionicons name="refresh" size={14} color="#FF0A6C" />
                  )}
                  <Text style={styles.actionBtnText}>
                    {refreshing ? 'Refreshing…' : 'Refresh'}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>

          <Text style={styles.subtitle}>
            Our AI reads every open job and ranks the ones that best
            match your skills, profile and goals — with a short reason
            on each card. Tap{' '}
            <Text style={styles.subtitleAccent}>Refresh</Text> any time
            to see the freshest matches.
          </Text>
        </View>

        {renderContent()}
      </View>
    </SafeAreaView>
  );
}

function JobCard({ rec }: { rec: Recommendation }) {
  const { job, rank, matchScore, explanation } = rec;
  return (
    <Pressable
      style={styles.card}
      onPress={() => router.push(`/student/jobs/${job.id}`)}
    >
      {/* Rank + match score banner — surfaces the AI ranking right at
          the top of every card so the user can see WHY this job is here. */}
      <View style={styles.rankRow}>
        <View style={styles.rankPill}>
          <Ionicons name="trophy-outline" size={11} color="#FFFFFF" />
          <Text style={styles.rankPillText}>#{rank}</Text>
        </View>
        {matchScore != null ? (
          <View style={styles.scorePill}>
            <Ionicons name="sparkles-outline" size={11} color="#FF0A6C" />
            <Text style={styles.scorePillText}>
              {Math.round(matchScore)}% match
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.cardTop}>
        {job.businessLogoUrl ? (
          <Image source={{ uri: job.businessLogoUrl }} style={styles.logo} />
        ) : (
          <View style={styles.logoPlaceholder}>
            <Text style={styles.logoLetter}>
              {job.businessName?.charAt(0)?.toUpperCase()}
            </Text>
          </View>
        )}

        <View style={styles.cardTitleArea}>
          <Text style={styles.jobTitle}>{job.title}</Text>
          <Text style={styles.businessName}>{job.businessName}</Text>
        </View>
      </View>

      <View style={styles.locationRow}>
        <Ionicons name="location-outline" size={12} color="#6B7280" />

        {job.isRemote ? (
          <View style={styles.remoteBadge}>
            <Text style={styles.remoteText}>Remote</Text>
          </View>
        ) : (
          <Text style={styles.locationText}>
            {job.location || 'No location'}
          </Text>
        )}
      </View>

      <Text style={styles.wageText}>
        {formatCurrency(job.currency)} {job.wageAmount} /{' '}
        {formatWageType(job.wageType)}
      </Text>

      <View style={styles.deadlineRow}>
        <Ionicons name="calendar-outline" size={12} color="#6B7280" />
        <Text style={styles.deadlineText}>
          Apply by {formatDate(job.deadline)}
        </Text>
      </View>

      {/* AI-generated reason for the ranking — short, plain English. */}
      {explanation ? (
        <View style={styles.reasonRow}>
          <Ionicons name="bulb-outline" size={11} color="#FF0A6C" />
          <Text style={styles.reasonText} numberOfLines={3}>
            {explanation}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function formatCurrency(currency: string | null) {
  if (!currency || currency === 'EUR') return '€';
  if (currency === 'USD') return '$';
  return currency;
}

function formatWageType(type: string) {
  if (!type) return '';
  return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}

function formatDate(date: string | null) {
  if (!date) return 'No deadline';

  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  page: {
    flex: 1,
    width: '100%',
    // Widened — user wanted recommendations to use the full screen
    // width like a normal listing instead of a narrow centered column.
    maxWidth: isWeb ? 1280 : undefined,
    alignSelf: 'center',
    paddingHorizontal: isWeb ? 32 : 14,
    paddingTop: 10,
  },

  header: {
    marginBottom: 10,
  },

  // New header pattern — chip + big title + subtitle, mirrors the
  // business-mode pages (e.g. /business/jobs, /business/search).
  // Replaces the bare "huge title at the very top" layout the user
  // disliked. Same family on both web and mobile.
  headerStrip: {
    gap: 8,
    marginBottom: 14,
  },
  headerChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  headerChipText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 11,
  },
  // "AI matchmaker" eyebrow chip — solid pink with a sparkle so the
  // page reads as the magical AI-driven view it is.
  aiChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FF0A6C',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  aiChipText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 11,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  titleSparkle: {
    color: '#FF0A6C',
    fontSize: isWeb ? 28 : 22,
  },
  subtitleAccent: { color: '#FF0A6C', fontWeight: '900' },
  subtitle: {
    fontSize: 13,
    color: '#6B7280',
    lineHeight: 19,
    fontWeight: '600',
  },

  backButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EDEDF3',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },

  title: {
    fontSize: isWeb ? 28 : 22,
    fontWeight: '900',
    color: '#100525',
    flexShrink: 1,
  },

  // Title + action-buttons row. Wraps on narrow screens so the buttons
  // don't get clipped on a phone.
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    flexWrap: 'wrap',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  // Pink-outline Refresh button — quiet, doesn't compete with the
  // primary AI button. ActivityIndicator replaces the icon while
  // the fast Java ranker re-runs.
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  actionBtnText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 11.5,
    letterSpacing: 0.2,
    textTransform: 'uppercase',
  },

  // Solid-pink primary Rank-with-AI button. Stands out because it
  // triggers the more expensive OpenAI call — the user should know
  // they're opting in to the slower (but smarter) path.
  aiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#FF0A6C',
  },
  aiBtnText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 11.5,
    letterSpacing: 0.2,
    textTransform: 'uppercase',
  },

  // Small caption under the title row explaining which ranker
  // produced the current list (fast quick-match vs AI).
  subtitleText: {
    fontSize: 11.5,
    color: '#6B7280',
    fontWeight: '600',
    marginTop: 2,
    marginBottom: 4,
  },

  list: {
    paddingBottom: 90,
    gap: 10,
  },

  webList: {
    paddingBottom: 90,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 13,
    padding: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
    // 48% + 48% + 14px gap can spill past 100% on narrow web viewports —
    // drop the per-card width slightly so the 2-up grid always fits.
    width: isWeb ? '47%' : '100%',
    flexGrow: isWeb ? 1 : undefined,
    minWidth: isWeb ? 260 : undefined,
    shadowColor: '#000000',
    shadowOpacity: 0.05,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },

  // Rank + match-score banner — sits above the card title so the user
  // sees the AI ranking at a glance.
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  rankPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FF0A6C',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  rankPillText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 10.5,
  },
  scorePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  scorePillText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 10.5,
  },
  // AI-generated reason for the ranking — small pink-tinted strip at
  // the bottom of each card.
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F1F6',
  },
  reasonText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
    color: '#374151',
    fontWeight: '600',
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },

  logo: {
    width: 32,
    height: 32,
    borderRadius: 16,
    marginRight: 9,
  },

  logoPlaceholder: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 9,
  },

  logoLetter: {
    color: '#FF0A6C',
    fontWeight: '700',
    fontSize: 13,
  },

  cardTitleArea: {
    flex: 1,
  },

  jobTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#100525',
    marginBottom: 3,
  },

  businessName: {
    fontSize: 10.5,
    color: '#4B5563',
  },

  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 7,
  },

  locationText: {
    fontSize: 10.5,
    color: '#4B5563',
  },

  remoteBadge: {
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },

  remoteText: {
    fontSize: 9.5,
    color: '#FF0A6C',
    fontWeight: '900',
  },

  wageText: {
    fontSize: 11.5,
    color: '#FF0A6C',
    fontWeight: '700',
    marginBottom: 9,
  },

  deadlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },

  deadlineText: {
    fontSize: 9.5,
    color: '#6B7280',
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },

  centerText: {
    marginTop: 8,
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
  },

  errorText: {
    fontSize: 12,
    color: '#DC2626',
    textAlign: 'center',
    marginBottom: 12,
  },

  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#100525',
  },

  // Quiet, link-style refresh — keeps the page reading as an empty
  // state, not an error page with a pink "Retry" button.
  refreshLink: {
    marginTop: 14,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  refreshLinkText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 12,
    textDecorationLine: 'underline',
  },
  // Pink pill replacement for the small text-link Refresh — same
  // shape as the jobs-home empty-state Refresh button so both pages
  // feel like one family.
  refreshButton: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 14,
    backgroundColor: '#FF0A6C',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  refreshButtonText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 13.5,
    letterSpacing: 0.3,
  },
});