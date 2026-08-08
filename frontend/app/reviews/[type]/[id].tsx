/**
 * /reviews/[type]/[id] — the dedicated reviews page.
 *
 * One screen, two modes, driven by whether the path `id` matches the
 * currently-signed-in user's id:
 *
 *   • SOMEONE ELSE'S PROFILE
 *       Single list: every review that account has received. No tabs,
 *       no delete buttons. Click the star row anywhere in the app
 *       (student / business / other-user / guest views) to land here.
 *
 *   • YOUR OWN PROFILE
 *       Two-tab page:
 *         "Received"  — same list as above, but for your own account.
 *         "I gave"    — the reviews YOU wrote about other people, with
 *                       a small delete icon on each card. Deleting a
 *                       review here also removes it from the receiver's
 *                       profile (the backend deletes the row).
 *
 * Type-in-URL convention matches the existing /api/reviews/user/{type}/{id}
 * backend route so we don't introduce a second naming scheme.
 *
 * The visual chrome (pink wash page, white cards, NexaXBold typography,
 * pink eyebrow chip) is intentionally copied from the other top-level
 * profile pages so this screen drops into the design system seamlessly.
 */
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
  Dimensions,
} from 'react-native';

import { prettyAlert } from '@/components/PrettyAlert';
import { API_BASE_URL, apiFetch, authedFetch, getAccessToken } from '@/lib/api';
import { supabase } from '@/lib/supabase';

const isWeb = Platform.OS === 'web';

const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

type Review = {
  id: string;
  reviewerId: string;
  reviewerType: string;
  reviewerName: string | null;
  reviewerAvatarUrl: string | null;
  revieweeId?: string;
  revieweeType?: string;
  /** For the "I gave" tab the backend swaps in the reviewee's name +
   *  avatar in those same fields (see ReviewServiceImpl#getMyReviews),
   *  so we reuse one row type for both. */
  jobId: string;
  jobTitle: string | null;
  stars: number;
  comment: string | null;
  createdAt: string;
};

type Me = { userId?: string | null; userType?: string | null };

export default function ReviewsListPage() {
  // Path params — type and id of the reviewee.
  const params = useLocalSearchParams<{ type: string; id: string }>();
  const targetType = String(params.type ?? '').toLowerCase();
  const targetId = String(params.id ?? '');

  const [me, setMe] = useState<Me>({});
  const [meLoading, setMeLoading] = useState(true);
  const [received, setReceived] = useState<Review[]>([]);
  const [given, setGiven] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'received' | 'given'>('received');

  // Self-mode is true only when the path id matches the current
  // user's id AND the type matches their role. Otherwise we render
  // someone else's profile.
  const isSelf = useMemo(
    () =>
      !!me.userId
      && me.userId === targetId
      && (me.userType ?? '').toLowerCase() === targetType,
    [me, targetId, targetType],
  );

  // ────────────────────────── data fetching ──────────────────────────
  useEffect(() => {
    (async () => {
      try {
        // Pull the user id from the Supabase session directly —
        // /api/auth/me only returns userType, not the id, and our
        // DB primary keys (Student.id, Business.id, OtherUser.id)
        // are kept in sync with auth.users.id so the session id is
        // exactly what the path param will match against.
        const { data: { session } } = await supabase.auth.getSession();
        const sessionUserId = session?.user?.id ?? null;

        let userType: string | null = null;
        const token = session?.access_token ?? (await getAccessToken());
        if (token) {
          try {
            const data = await apiFetch('/api/auth/me', {}, token);
            userType = data?.userType ?? null;
          } catch {
            // /api/auth/me failed — fall back to a public view.
          }
        }

        setMe({ userId: sessionUserId, userType });
      } catch {
        /* unauth view — public profile read still works */
      } finally {
        setMeLoading(false);
      }
    })();
  }, []);

  const loadReceived = useCallback(async () => {
    try {
      // The /api/reviews/user/{type}/{id} backend route is
      // .authenticated() (see SecurityConfig), so a bare fetch with
      // no Authorization header always 401s — that's what was making
      // the chip say "5 reviews" while the page below listed nothing.
      // We grab the current Supabase token and pass it through
      // apiFetch so the request actually authenticates. Guests with
      // no token fall through to a bare fetch in case the backend
      // ever marks this route public; today they'll still see an
      // empty list, but at least the path is unambiguous.
      const token = await getAccessToken();
      if (token) {
        const rows = (await apiFetch(
          `/api/reviews/user/${targetType}/${targetId}`,
          {},
          token,
        )) as Review[];
        setReceived(Array.isArray(rows) ? rows : []);
        return;
      }
      const res = await fetch(
        `${API_BASE_URL}/api/reviews/user/${targetType}/${targetId}`,
      );
      if (!res.ok) {
        setReceived([]);
        return;
      }
      setReceived(await res.json());
    } catch {
      setReceived([]);
    }
  }, [targetType, targetId]);

  const loadGiven = useCallback(async () => {
    try {
      const rows = (await authedFetch('/api/reviews/my')) as Review[];
      setGiven(Array.isArray(rows) ? rows : []);
    } catch {
      setGiven([]);
    }
  }, []);

  useEffect(() => {
    if (meLoading) return;
    setLoading(true);
    (async () => {
      await loadReceived();
      if (isSelf) await loadGiven();
      setLoading(false);
    })();
  }, [meLoading, isSelf, loadReceived, loadGiven]);

  // ────────────────────────── delete action ──────────────────────────
  const deleteOne = async (review: Review) => {
    const ok = await prettyAlert({
      title: 'Delete this review?',
      message:
        'It will disappear from your "I gave" list AND from the receiver\'s profile. This cannot be undone.',
      kind: 'warning',
      confirm: true,
      okText: 'Delete',
      cancelText: 'Keep',
    });
    if (!ok) return;
    try {
      await authedFetch(`/api/reviews/${review.id}`, { method: 'DELETE' });
      // Optimistically drop the row from both lists — the receiver-side
      // copy may be the same backend row, so refreshing both keeps the
      // user's view honest if they switch tabs.
      setGiven((rows) => rows.filter((r) => r.id !== review.id));
      setReceived((rows) => rows.filter((r) => r.id !== review.id));
    } catch (err: any) {
      await prettyAlert({
        title: "Couldn't delete review",
        message: err?.message ?? 'Something went wrong. Try again in a moment.',
        kind: 'error',
      });
    }
  };

  // ────────────────────────── render ──────────────────────────
  if (!targetType || !targetId) {
    return (
      <SafeAreaView style={styles.safe}>
        <MobileTopBar />
        <View style={styles.center}>
          <Text style={styles.errorText}>Missing review target.</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (loading || meLoading) {
    return (
      <SafeAreaView style={styles.safe}>
        <MobileTopBar />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={PINK} />
          <Text style={styles.centerText}>Loading reviews…</Text>
        </View>
      </SafeAreaView>
    );
  }

  const rows = isSelf && tab === 'given' ? given : received;
  const avg = rows.length
    ? rows.reduce((s, r) => s + (r.stars ?? 0), 0) / rows.length
    : 0;

  return (
    <SafeAreaView style={styles.safe}>
      {/* Mobile-only rose-pink top bar with the SkillBridge logo —
          matches the chrome the student / business / other-user
          layouts inject above their content. SafeAreaView above
          handles the status-bar / notch inset so the pink bar
          sits BELOW the system UI instead of overlapping it (which
          was the "header too high" report). */}
      <MobileTopBar />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
      >
        <View style={styles.page}>
          {/* Top row — back + eyebrow chip, same family as the
              business / student / other-user profiles. */}
          <View style={styles.topRow}>
            <Pressable
              style={styles.backButton}
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <Ionicons name="chevron-back" size={18} color={PINK} />
            </Pressable>
            <View style={styles.headerChip}>
              <Ionicons name="star-outline" size={12} color={PINK} />
              <Text style={styles.headerChipText}>
                {isSelf ? 'Your reviews' : 'Reviews'}
              </Text>
            </View>
          </View>

          {/* Summary card — average stars + count for whichever tab
              is currently visible. */}
          <View style={styles.summaryCard}>
            <View style={styles.summaryStars}>
              <Stars value={avg} size={22} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.summaryAvg}>
                {avg ? avg.toFixed(1) : '0.0'}
              </Text>
              <Text style={styles.summarySub}>
                {rows.length} {rows.length === 1 ? 'review' : 'reviews'}
                {isSelf && tab === 'given' ? ' sent' : ''}
              </Text>
            </View>
          </View>

          {/* Tabs — own profile only. The Received tab uses the same
              backend endpoint as the public view; "I gave" uses
              /api/reviews/my which is auth-gated. */}
          {isSelf ? (
            <View style={styles.tabsRow}>
              <Pressable
                style={[styles.tab, tab === 'received' && styles.tabActive]}
                onPress={() => setTab('received')}
              >
                <Text
                  style={[
                    styles.tabText,
                    tab === 'received' && styles.tabTextActive,
                  ]}
                >
                  Received ({received.length})
                </Text>
              </Pressable>
              <Pressable
                style={[styles.tab, tab === 'given' && styles.tabActive]}
                onPress={() => setTab('given')}
              >
                <Text
                  style={[
                    styles.tabText,
                    tab === 'given' && styles.tabTextActive,
                  ]}
                >
                  Sent ({given.length})
                </Text>
              </Pressable>
            </View>
          ) : null}

          {rows.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="chatbubble-ellipses-outline" size={28} color={PINK} />
              <Text style={styles.emptyTitle}>
                {isSelf && tab === 'given' ? 'No reviews sent yet' : 'No reviews yet'}
              </Text>
              <Text style={styles.emptySub}>
                {isSelf && tab === 'given'
                  ? 'After you finish a job, you can send a review to the other side from the job detail page.'
                  : 'Reviews appear here once a completed job is reviewed.'}
              </Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {rows.map((r) => (
                <ReviewCard
                  key={r.id}
                  review={r}
                  canDelete={isSelf && tab === 'given'}
                  onDelete={() => deleteOne(r)}
                />
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// ───────────────────────── helpers / sub-components ─────────────────────────

/**
 * Mobile-only rose-pink top bar with the centred SkillBridge logo.
 * No-op on web (the web sidebar already shows the brand). Mirrors
 * the bar baked into the student / business / other-user layout
 * groups — this page lives at /reviews/[type]/[id], which is OUTSIDE
 * those groups, so we render the same chrome inline here so the
 * design family stays consistent when the user lands here from a
 * profile rating-pill tap.
 */
function MobileTopBar() {
  if (isWeb) return null;
  return (
    <View style={styles.mobileTopBar}>
      <Image
        source={require('@/assets/images/skillbridge-logo-pink.png')}
        style={styles.mobileTopLogo}
        resizeMode="contain"
      />
    </View>
  );
}

function Stars({ value, size = 14 }: { value: number; size?: number }) {
  // Render exactly 5 icons; fill is based on rounded-half value so 4.4
  // shows 4 full + 1 half, 4.7 shows 5 full.
  const full = Math.floor(value);
  const half = value - full >= 0.5;
  return (
    <View style={{ flexDirection: 'row', gap: 2 }}>
      {Array.from({ length: 5 }).map((_, i) => {
        const name: keyof typeof Ionicons.glyphMap =
          i < full ? 'star' : i === full && half ? 'star-half' : 'star-outline';
        return <Ionicons key={i} name={name} size={size} color="#F2B100" />;
      })}
    </View>
  );
}

function ReviewCard({
  review,
  canDelete,
  onDelete,
}: {
  review: Review;
  canDelete: boolean;
  onDelete: () => void;
}) {
  const created = review.createdAt
    ? new Date(review.createdAt).toLocaleDateString(undefined, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '';
  return (
    <View style={styles.reviewCard}>
      <View style={styles.reviewCardHeader}>
        {review.reviewerAvatarUrl ? (
          <Image
            source={{ uri: review.reviewerAvatarUrl }}
            style={styles.reviewerAvatar}
          />
        ) : (
          <View style={[styles.reviewerAvatar, styles.reviewerAvatarFallback]}>
            <Ionicons name="person" size={18} color={PINK} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.reviewerName} numberOfLines={1}>
            {review.reviewerName || 'Someone'}
          </Text>
          <Text style={styles.reviewerType}>
            {formatType(review.reviewerType)}
            {review.jobTitle ? ` · ${review.jobTitle}` : ''}
          </Text>
        </View>
        {canDelete ? (
          <Pressable
            style={styles.deleteBtn}
            onPress={onDelete}
            accessibilityRole="button"
            accessibilityLabel="Delete this review"
          >
            <Ionicons name="trash-outline" size={15} color="#D80000" />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.reviewStarsRow}>
        <Stars value={review.stars ?? 0} size={14} />
        <Text style={styles.reviewDate}>{created}</Text>
      </View>
      {review.comment ? (
        <Text style={styles.reviewComment}>{review.comment}</Text>
      ) : (
        <Text style={styles.reviewCommentEmpty}>No comment left.</Text>
      )}
    </View>
  );
}

function formatType(raw?: string | null): string {
  if (!raw) return '';
  const t = raw.toUpperCase();
  if (t === 'STUDENT') return 'Student';
  if (t === 'OTHER_USER') return 'Skilled user';
  if (t === 'BUSINESS') return 'Business';
  return raw;
}

// ───────────────────────── styles ─────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFF7FB' },

  /* Mobile rose-pink top bar — same dimensions + palette as the
     student/business/other-user layout bars so the page reads as
     part of the same chrome family. */
  mobileTopBar: {
    height: 60,
    backgroundColor: '#EFBBCC',
    borderBottomWidth: 1,
    borderBottomColor: '#D89AAB',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  mobileTopLogo: {
    width: 170,
    height: 44,
  },

  scroll: { paddingBottom: 100 },
  page: {
    width: '100%',
    maxWidth: 920,
    alignSelf: 'center',
    paddingHorizontal: isWeb ? 28 : 14,
    paddingTop: 14,
    gap: 12,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 80 },
  centerText: { color: '#6B7280', fontSize: 13 },
  errorText: { color: '#D80000', fontSize: 13 },

  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  headerChipText: { color: PINK, fontWeight: '900', fontSize: 11 },

  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#ECECF2',
    padding: 14,
  },
  summaryStars: {},
  summaryAvg: { fontSize: 22, fontWeight: '900', color: '#100525' },
  summarySub: { fontSize: 12, color: '#6B7280', marginTop: 2 },

  tabsRow: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: '#ECECF2',
    gap: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
  },
  tabActive: { backgroundColor: PINK_LIGHT },
  tabText: { fontSize: 12.5, fontWeight: '700', color: '#6B7280' },
  tabTextActive: { color: PINK, fontWeight: '900' },

  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  emptyTitle: { fontSize: 15, fontWeight: '900', color: '#100525' },
  emptySub: {
    fontSize: 12.5,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 18,
  },

  reviewCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
    gap: 8,
  },
  reviewCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  reviewerAvatar: { width: 36, height: 36, borderRadius: 18 },
  reviewerAvatarFallback: {
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewerName: { fontSize: 13, fontWeight: '900', color: '#100525' },
  reviewerType: { fontSize: 11, color: '#6B7280', marginTop: 1 },
  deleteBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#FFF0F0',
    borderWidth: 1,
    borderColor: '#FFC8C8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewStarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reviewDate: { fontSize: 11, color: '#9CA3AF' },
  reviewComment: { fontSize: 13, color: '#374151', lineHeight: 19 },
  reviewCommentEmpty: { fontSize: 12, color: '#9CA3AF', fontStyle: 'italic' },
});
