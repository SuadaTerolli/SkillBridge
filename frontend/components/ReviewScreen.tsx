/**
 * ReviewScreen — shared "leave a review" form used by /student/review,
 * /other-user/review and /business/review.
 *
 * Reads the target via the URL query string:
 *   reviewedUserId    — UUID of the person being reviewed
 *   reviewedUserType  — 'student' | 'other_user' | 'business'
 *   viewer            — 'worker' (default) | 'business'
 *
 * The `viewer` param drives which data source is used to find the
 * eligible completed jobs:
 *   • viewer = 'worker'   → GET /api/jobs/my-applications, then filter
 *                            to ACCEPTED applications where the parent
 *                            job is COMPLETED and the business is the
 *                            reviewedUserId.
 *   • viewer = 'business' → GET /api/users/{reviewedUserType}/{reviewedUserId}/completed-jobs
 *                            (the JWT identifies the business; the
 *                            backend returns the list of completed jobs
 *                            this business shares with that worker).
 *
 * Either way: only jobs the two parties actually completed together
 * appear in the picker. If there are none, the screen tells the user
 * they can't review yet instead of letting them POST a doomed request.
 *
 * Redesign notes (matches the rest of the app):
 *   • Pink page wash (#FFF7FB), same as every authenticated page.
 *   • Back button + pink "Leave a review" chip share a single row at
 *     the top — no more standalone pink hero card eating half the
 *     viewport.
 *   • The "Pick the job" surface is a single horizontal pill row when
 *     there's more than one option, or a one-line readonly preview
 *     when there's exactly one — drastically less vertical real estate
 *     than the old per-job radio list. Below it: stars + optional
 *     comment, both packed into the same white section card.
 *   • Container caps at maxWidth 920 (web) so it doesn't stretch in
 *     half the screen with empty rails like the old design.
 */
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { prettyAlert } from '@/components/PrettyAlert';
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';
const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

type CompletedJob = {
  id: string;        // jobId — the API param sent on submit
  title: string;
  completedAt?: string | null;
};

type Application = {
  id: string;
  jobId: string;
  jobTitle: string;
  businessId: string;
  businessName: string;
  jobStatus: string;
  status: string;
  respondedAt?: string | null;
};

const STAR_LABELS = ['', 'Poor', 'Fair', 'Good', 'Great', 'Excellent'];

function formatShortDate(date: string | null | undefined): string {
  if (!date) return '';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString();
}

export default function ReviewScreen() {
  const params = useLocalSearchParams<{
    reviewedUserId?: string;
    reviewedUserType?: string;
    /** 'business' when called from /business/review, otherwise 'worker'. */
    viewer?: string;
  }>();

  const viewer: 'worker' | 'business' =
    params.viewer === 'business' ? 'business' : 'worker';

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [eligibleJobs, setEligibleJobs] = useState<CompletedJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  /** Set of jobIds for which the SIGNED-IN user has ALREADY submitted
   *  a review. Used to (a) tag job pills as "already reviewed" and
   *  (b) flip the form into a read-only golden notice when the user
   *  selects one. The backend rejects duplicates with a 409 anyway,
   *  but surfacing it BEFORE submit is much nicer than learning
   *  after typing a comment. */
  const [reviewedJobIds, setReviewedJobIds] = useState<Set<string>>(
    () => new Set(),
  );

  useEffect(() => {
    loadEligibleJobs();
    loadMyReviewedJobIds();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.reviewedUserId, params.reviewedUserType, viewer]);

  /**
   * Pull GET /api/reviews/my once and stash the set of jobIds the
   * user has already reviewed. We don't filter by target — checking
   * by jobId alone is enough, because each job has exactly one
   * worker + one business and the (reviewer, jobId) pair is unique
   * server-side.
   */
  const loadMyReviewedJobIds = async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(`${API_BASE_URL}/api/reviews/my`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const rows = (await res.json()) as Array<{ jobId?: string }>;
      const ids = new Set<string>();
      for (const r of rows ?? []) {
        if (r?.jobId) ids.add(String(r.jobId));
      }
      setReviewedJobIds(ids);
    } catch {
      /* leave the set empty — submit will still surface the 409
       * with a friendly message if the user tries to double-review */
    }
  };

  const loadEligibleJobs = async () => {
    try {
      setLoading(true);
      setError('');

      if (!params.reviewedUserId || !params.reviewedUserType) {
        setError('Missing review target. Please reopen this page from the profile.');
        return;
      }

      const token = await getAccessToken();
      if (!token) {
        setError('Please sign in to leave a review.');
        return;
      }

      if (viewer === 'business') {
        // Business reviewing a worker — the backend returns the
        // completed jobs shared between the calling business (from
        // the JWT) and the given user.
        const type = params.reviewedUserType.toLowerCase();
        const res = await fetch(
          `${API_BASE_URL}/api/users/${type}/${params.reviewedUserId}/completed-jobs`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (!res.ok) {
          setError('Could not load your shared completed jobs. Please try again.');
          return;
        }
        const data: CompletedJob[] = await res.json();
        setEligibleJobs(Array.isArray(data) ? data : []);
        if (data.length === 1) setSelectedJobId(data[0].id);
        return;
      }

      // viewer === 'worker' — student / other-user reviewing a business.
      const res = await fetch(`${API_BASE_URL}/api/jobs/my-applications`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setError('Could not load your jobs. Please try again.');
        return;
      }
      const apps: Application[] = await res.json();
      const eligible = apps
        .filter(
          (a) =>
            a.status === 'ACCEPTED' &&
            a.jobStatus === 'COMPLETED' &&
            a.businessId === params.reviewedUserId,
        )
        .map(
          (a): CompletedJob => ({
            id: a.jobId,
            title: a.jobTitle,
            completedAt: a.respondedAt ?? null,
          }),
        );
      setEligibleJobs(eligible);
      if (eligible.length === 1) setSelectedJobId(eligible[0].id);
    } catch {
      setError('Could not load your jobs. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const selectedJob = useMemo(
    () =>
      eligibleJobs.find((j) => j.id === selectedJobId) || eligibleJobs[0] || null,
    [eligibleJobs, selectedJobId],
  );

  /** True when the currently-selected job is one the user has
   *  already reviewed — drives the golden notice + disables submit. */
  const selectedAlreadyReviewed = useMemo(
    () => !!(selectedJob && reviewedJobIds.has(selectedJob.id)),
    [selectedJob, reviewedJobIds],
  );

  const submit = async () => {
    if (!params.reviewedUserId || !params.reviewedUserType) {
      prettyAlert({
        title: 'Missing target',
        message: 'We couldn\'t determine who you\'re reviewing. Please reopen this page from the profile.',
        kind: 'warning',
      });
      return;
    }
    const jobId = selectedJobId ?? selectedJob?.id;
    if (!jobId) {
      prettyAlert({
        title: 'Pick a job',
        message: 'Choose the completed job you\'re reviewing.',
        kind: 'warning',
      });
      return;
    }
    if (stars < 1 || stars > 5) {
      prettyAlert({
        title: 'Pick a rating',
        message: 'Stars must be between 1 and 5.',
        kind: 'warning',
      });
      return;
    }

    try {
      setSubmitting(true);
      const token = await getAccessToken();
      if (!token) {
        await prettyAlert({
          title: 'Sign in required',
          message: 'Please sign in to leave a review.',
          kind: 'warning',
        });
        router.replace('/auth/sign-in');
        return;
      }
      const res = await fetch(`${API_BASE_URL}/api/reviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reviewedUserId: params.reviewedUserId,
          reviewedUserType: params.reviewedUserType,
          jobId,
          stars,
          comment: comment.trim() ? comment.trim() : null,
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let detail = `HTTP ${res.status}`;
        try {
          detail = JSON.parse(text)?.message || detail;
        } catch {
          if (text) detail = text;
        }
        prettyAlert({
          title: 'Could not submit review',
          message: detail,
          kind: 'error',
        });
        return;
      }
      await prettyAlert({
        title: 'Review submitted!',
        message: 'Thanks for sharing your feedback.',
        kind: 'success',
      });
      router.back();
    } catch (err: any) {
      prettyAlert({
        title: 'Could not submit',
        message: err?.message || 'Something went wrong.',
        kind: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.loadingPage}>
        <ReviewMobileTopBar />
        <View style={styles.loadingInner}>
          <ActivityIndicator size="large" color={PINK} />
          <Text style={styles.loadingText}>Loading jobs…</Text>
        </View>
      </SafeAreaView>
    );
  }

  const targetLabel =
    viewer === 'business' ? 'this worker' : 'this business';

  return (
    <SafeAreaView style={styles.pageSafe}>
      {/* Mobile-only rose-pink header strip with the SkillBridge
          logo. SafeAreaView above places it BELOW the notch /
          status bar — same chrome the student/business/other-user
          layouts inject everywhere else. No-op on web (web sidebar
          already shows the brand). */}
      <ReviewMobileTopBar />
      <ScrollView style={styles.page} contentContainerStyle={styles.content}>
        <View style={styles.card}>
        {/* TOP ROW — back + chip on a single row, same pattern as
            ReportScreen and the post-job page. */}
        <View style={styles.topRow}>
          <Pressable
            style={({ pressed }) => [
              styles.backButton,
              pressed && { opacity: 0.85 },
            ]}
            onPress={() => router.back()}
          >
            <Ionicons name="chevron-back" size={20} color={PINK} />
          </Pressable>
          <View style={styles.headerChip}>
            <Ionicons name="star-outline" size={12} color={PINK} />
            <Text style={styles.headerChipText}>Leave a review</Text>
          </View>
        </View>

        <Text style={styles.title}>Leave a review</Text>
        <Text style={styles.titleSubtitle}>
          Reviews help everyone on SkillBridge make better decisions —
          honest, specific feedback is the most useful kind.
        </Text>

        {/* GOLDEN "already reviewed" notice lives at the TOP of the
            page now — the user wanted it visible as soon as they
            land here, not buried inside the "Your feedback" section.
            Mirrors the same gold palette used by the validity lines
            on the profile pages so the design language stays
            consistent. */}
        {!error && eligibleJobs.length > 0 && selectedAlreadyReviewed ? (
          <View style={styles.alreadyNotice}>
            <Ionicons name="star" size={14} color="#A35E00" />
            <Text style={styles.alreadyNoticeText}>
              You've already reviewed this job — only one review per
              completed job is allowed.
              {eligibleJobs.length > 1
                ? ' Pick a different job below to leave another review.'
                : ''}
            </Text>
          </View>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={16} color="#B91C1C" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {!error && eligibleJobs.length === 0 ? (
          // Empty state — the calling user hasn't actually finished a
          // job with this target, so the review can't be submitted.
          // Same Section pattern, just with a helpful message inside.
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionIconBox}>
                <Ionicons name="time-outline" size={15} color={PINK} />
              </View>
              <Text style={styles.sectionTitle}>No completed jobs yet</Text>
            </View>
            <Text style={styles.emptyText}>
              You can leave a review only after a job between you and{' '}
              {targetLabel} is marked as completed. If you've finished
              one and don't see it here, ask the business to mark the
              job as completed first.
            </Text>
          </View>
        ) : null}

        {!error && eligibleJobs.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionIconBox}>
                <Ionicons name="star" size={15} color={PINK} />
              </View>
              <Text style={styles.sectionTitle}>Your feedback</Text>
            </View>

            {/* The "already reviewed" gold notice moved to the TOP
                of the page (see the block above the section card).
                Keeping it both here and at the top was redundant. */}

            {/* JOB ROW — single line. If there's one completed job, we
                show it as a compact pink-fill pill (read-only). If there
                are several, render them as a one-line horizontal scroll
                of pills so the picker takes minimal vertical space.
                Pills the user has already reviewed get a small "✓"
                badge so they can tell at a glance which are still
                fair game. */}
            <Text style={styles.fieldLabel}>
              Job <Text style={styles.required}>*</Text>
            </Text>
            {eligibleJobs.length === 1 ? (
              <View style={styles.jobPillSingle}>
                <Ionicons name="briefcase" size={14} color={PINK} />
                <Text style={styles.jobPillTitle} numberOfLines={1}>
                  {eligibleJobs[0].title}
                </Text>
                {eligibleJobs[0].completedAt ? (
                  <Text style={styles.jobPillMeta}>
                    Completed {formatShortDate(eligibleJobs[0].completedAt)}
                  </Text>
                ) : null}
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.jobScroll}
                contentContainerStyle={styles.jobScrollContent}
              >
                {eligibleJobs.map((j) => {
                  const active = (selectedJobId ?? eligibleJobs[0]?.id) === j.id;
                  const reviewed = reviewedJobIds.has(j.id);
                  return (
                    <Pressable
                      key={j.id}
                      style={[styles.jobPill, active && styles.jobPillActive]}
                      onPress={() => setSelectedJobId(j.id)}
                    >
                      <Ionicons
                        name="briefcase-outline"
                        size={12}
                        color={active ? '#FFFFFF' : PINK}
                      />
                      <Text
                        style={[
                          styles.jobPillText,
                          active && styles.jobPillTextActive,
                        ]}
                        numberOfLines={1}
                      >
                        {j.title}
                      </Text>
                      {reviewed ? (
                        <Ionicons
                          name="checkmark-circle"
                          size={12}
                          color={active ? '#FFFFFF' : '#A35E00'}
                        />
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {/* STARS — compact row + caption inline. No bulky panel. */}
            <Text style={[styles.fieldLabel, { marginTop: 16 }]}>
              Rating <Text style={styles.required}>*</Text>
            </Text>
            <View style={styles.starsBlock}>
              <View style={styles.starsRow}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Pressable
                    key={n}
                    onPress={() => setStars(n)}
                    style={styles.starButton}
                    hitSlop={6}
                  >
                    <Ionicons
                      name={n <= stars ? 'star' : 'star-outline'}
                      size={isWeb ? 28 : 26}
                      color={PINK}
                    />
                  </Pressable>
                ))}
              </View>
              <Text style={styles.starsCaption}>
                {stars} / 5 · {STAR_LABELS[stars]}
              </Text>
            </View>

            {/* COMMENT — optional. */}
            <Text style={[styles.fieldLabel, { marginTop: 12 }]}>
              Comment (optional)
            </Text>
            <Text style={styles.fieldHint}>
              Up to 2000 characters. Be honest and specific.
            </Text>
            <TextInput
              value={comment}
              onChangeText={setComment}
              placeholder="What was the work like? What would others want to know?"
              placeholderTextColor="#9CA3AF"
              multiline
              numberOfLines={4}
              maxLength={2000}
              style={styles.textArea}
              editable={!submitting}
            />
            <Text style={styles.charCount}>{comment.length} / 2000</Text>
          </View>
        ) : null}

        {/* Action row — Cancel + Submit, mirrors post.tsx so the page
            reads as part of the same family.
            In the no-eligible-jobs / error states we render NOTHING
            here — the user already has a Back button at the top of the
            page (the pink topRow), so a second "Back" pill at the
            bottom was redundant. */}
        {!error && eligibleJobs.length > 0 ? (
          <View style={styles.buttonRow}>
            <Pressable
              style={styles.cancelButton}
              onPress={() => router.back()}
              disabled={submitting}
            >
              <Ionicons name="chevron-back" size={14} color={PINK} />
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>

            <Pressable
              style={[
                styles.submitButton,
                (submitting || selectedAlreadyReviewed) && styles.disabledButton,
              ]}
              onPress={submit}
              // Disabled when the selected job already has a review
              // by this user — the golden notice above explains why,
              // and the button switches label to "Already reviewed".
              disabled={submitting || selectedAlreadyReviewed}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons
                    name={selectedAlreadyReviewed ? 'lock-closed' : 'send'}
                    size={14}
                    color="#FFFFFF"
                  />
                  <Text style={styles.submitText}>
                    {selectedAlreadyReviewed ? 'Already reviewed' : 'Submit review'}
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        ) : null}
      </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Mobile-only rose-pink top bar with the centred SkillBridge logo —
 * matches the chrome the student/business/other-user layout groups
 * inject above their content. The leave-a-review screen is rendered
 * outside those groups (it's mounted at /student/review etc. but
 * via a tiny shim that doesn't apply the layout chrome), so we
 * render the same header inline here.
 */
function ReviewMobileTopBar() {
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

const styles = StyleSheet.create({
  // Outer page wrapper that hosts the mobile header + ScrollView
  // (using SafeAreaView so the header sits BELOW the notch).
  pageSafe: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  /* Mobile rose-pink top bar — same height + palette as the
     student / business / other-user layout bars. Renders only on
     native (web has its own sidebar chrome). */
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
  /* Wrapper around the spinner + caption inside the loading
     screen — keeps them centred while the SafeAreaView + top bar
     above use the natural top alignment. */
  loadingInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },

  page: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  content: {
    padding: isWeb ? 24 : 14,
    paddingBottom: 80,
    alignItems: 'center',
  },
  // Outer column — same width budget as post.tsx so review reads as a
  // sibling page. The old design was using maxWidth 780 + 24 padding,
  // which on a 1440px desktop left vast empty rails on either side.
  card: {
    width: '100%',
    maxWidth: 920,
    backgroundColor: 'transparent',
    padding: 0,
    gap: 14,
  },
  loadingPage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF7FB',
  },
  loadingText: {
    marginTop: 8,
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '600',
  },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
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
  title: {
    fontSize: isWeb ? 26 : 22,
    fontWeight: '900',
    color: '#100525',
    marginTop: 4,
  },
  titleSubtitle: {
    fontSize: 12.5,
    color: '#6B7280',
    fontWeight: '600',
    lineHeight: 17,
    marginBottom: 6,
  },

  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 22 : 14,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    shadowColor: PINK,
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#FFE9F2',
  },
  sectionIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#FFE4EE',
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 14, fontWeight: '900', color: '#100525' },

  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#100525',
    marginTop: 4,
    marginBottom: 6,
  },
  fieldHint: {
    fontSize: 11.5,
    color: '#6B7280',
    lineHeight: 16,
    marginBottom: 6,
  },
  required: { color: PINK, fontWeight: '900' },

  // SINGLE job → pink-fill pill on its own row. Reads as "Job: X" in
  // one glance — much tighter than the previous radio-button card.
  jobPillSingle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1.5,
    borderColor: PINK,
    flexWrap: 'wrap',
  },
  jobPillTitle: {
    color: PINK,
    fontWeight: '900',
    fontSize: 13.5,
    flexShrink: 1,
  },
  jobPillMeta: {
    color: '#6B7280',
    fontWeight: '700',
    fontSize: 11.5,
    marginLeft: 'auto',
  },

  // MULTIPLE jobs → horizontal scroll of pills, one line.
  jobScroll: { marginBottom: 4 },
  jobScrollContent: { gap: 8, paddingVertical: 2 },
  jobPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: PINK_BORDER,
    maxWidth: 260,
  },
  jobPillActive: { backgroundColor: PINK, borderColor: PINK },
  jobPillText: { color: PINK, fontWeight: '900', fontSize: 12.5 },
  jobPillTextActive: { color: '#FFFFFF' },

  // Stars — light pink wash strip + caption, much smaller than the
  // old hero-style card.
  starsBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#FFF6FA',
    borderWidth: 1,
    borderColor: '#FBD3E2',
    flexWrap: 'wrap',
  },
  starsRow: { flexDirection: 'row', gap: 4 },
  starButton: { padding: 2 },
  starsCaption: {
    color: PINK,
    fontWeight: '900',
    fontSize: 12.5,
  },

  textArea: {
    backgroundColor: '#FAFAFD',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
    padding: 14,
    fontSize: 13,
    color: '#100525',
    minHeight: 90,
    textAlignVertical: 'top',
    marginBottom: 4,
    outlineStyle: 'none' as any,
  },
  charCount: {
    alignSelf: 'flex-end',
    fontSize: 11,
    color: '#9CA3AF',
    fontWeight: '700',
  },
  emptyText: {
    fontSize: 13,
    color: '#374151',
    lineHeight: 19,
    fontWeight: '600',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  errorText: {
    fontSize: 13,
    color: '#B91C1C',
    fontWeight: '700',
    flex: 1,
  },

  /* Golden "already reviewed" notice — same palette as the validity
     lines on the profile pages, so the design language stays
     consistent. Sits at the top of the form's Your Feedback section
     whenever the currently-selected job already has a review by the
     signed-in user. */
  alreadyNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#FFF8E1',
    borderWidth: 1,
    borderColor: '#FCD34D',
    marginBottom: 10,
  },
  alreadyNoticeText: {
    flex: 1,
    color: '#5B3A00',
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
  },

  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    padding: 12,
  },
  cancelButton: {
    flex: 1,
    flexBasis: '48%',
    height: 42,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: PINK,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  cancelText: { color: PINK, fontWeight: '900', fontSize: 13 },
  submitButton: {
    flex: 1,
    flexBasis: '48%',
    height: 42,
    borderRadius: 12,
    backgroundColor: PINK,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  submitText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },
  disabledButton: { opacity: 0.7 },
});
