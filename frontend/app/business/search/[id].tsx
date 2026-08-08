import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import MediaViewer, { MediaKind } from '@/components/MediaViewer';
import { prettyAlert } from '@/components/PrettyAlert';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

type Skill = {
  id: number;
  name: string;
  proficiencyLevel?: string;
};

type Review = {
  id: string;
  stars: number;
  comment: string | null;
  reviewerName: string;
  jobTitle: string;
  createdAt: string;
};

type CompletedJob = {
  id: string;
  title: string;
  completedAt: string;
};

type OpenJob = {
  id: string;
  title: string;
  location: string | null;
  isRemote: boolean;
  wageAmount: number;
  wageType: string;
  currency: string | null;
};

type UserProfile = {
  id: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  avatarUrl: string | null;
  bio: string | null;
  city: string | null;
  country?: string | null;
  address?: string | null;
  postalCode?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;

  universityName?: string | null;
  fieldOfStudy?: string | null;
  degreeLevel?: string | null;
  enrollmentYear?: number | null;
  graduationYear?: number | null;
  studentCardUrl?: string | null;

  occupation?: string | null;
  workExperienceYears?: number | null;

  cvUrl?: string | null;
  skills: Skill[];
  averageStars: number | null;
  reviewCount: number;
};

export default function BusinessSearchProfileScreen() {
  const { id, type } = useLocalSearchParams<{
    id: string;
    type?: 'student' | 'other_user';
  }>();

  const userType = type || 'student';

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [completedJobs, setCompletedJobs] = useState<CompletedJob[]>([]);
  const [loading, setLoading] = useState(true);
  // In-app media viewer (avatar / student card / CV).
  const [viewer, setViewer] = useState<{
    visible: boolean;
    url: string | null;
    kind: MediaKind;
    title?: string;
    downloadName?: string;
  }>({ visible: false, url: null, kind: 'avatar' });
  const closeViewer = () => setViewer((v) => ({ ...v, visible: false }));

  const [requestModalVisible, setRequestModalVisible] = useState(false);
  const [openJobs, setOpenJobs] = useState<OpenJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [loadingOpenJobs, setLoadingOpenJobs] = useState(false);
  const [sendingRequest, setSendingRequest] = useState(false);

  const [reviewModalVisible, setReviewModalVisible] = useState(false);
  const [selectedReviewJobId, setSelectedReviewJobId] = useState<string | null>(
    null
  );
  const [reviewStars, setReviewStars] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const [reportModalVisible, setReportModalVisible] = useState(false);
  const [reportReason, setReportReason] = useState('inappropriate_behavior');
  const [reportDescription, setReportDescription] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  // Custom in-app success popup — RN's Alert.alert on web is silently
  // a no-op on some setups, so the user had no idea their report
  // went through. This explicit Modal renders identically on web and
  // mobile so the confirmation is always visible.
  const [reportDoneVisible, setReportDoneVisible] = useState(false);
  // Same kind of cross-platform success popup for the Request-for-Job
  // flow — Alert.alert was being silently dropped on web so the user
  // had no way to know their request actually went through.
  const [requestSentVisible, setRequestSentVisible] = useState(false);

  // Active (PENDING) job requests this business has sent to THIS
  // worker. Keyed by request id; populated from /api/jobs/my-sent-requests
  // on mount and after each send/cancel. When this list is non-empty
  // we render a gold "you've requested this user" banner + flip the
  // primary CTA from "Request for Job" to "Remove request".
  const [activeRequests, setActiveRequests] = useState<
    Array<{ id: string; jobId: string; jobTitle: string; jobStatus: string }>
  >([]);
  const [cancellingRequest, setCancellingRequest] = useState(false);

  useEffect(() => {
    if (id) {
      loadProfile();
      loadActiveRequests();
    }
  }, [id, type]);

  const loadProfile = async () => {
    try {
      setLoading(true);

      const profilePath =
        userType === 'student'
          ? `/api/students/${id}/public`
          : `/api/other-users/${id}/public`;

      // Send the auth token even though the endpoint is "public" — the
      // backend uses the caller's userType (resolved from the JWT) to
      // bypass profile-visibility rules when the caller is a business.
      // Without the token, the request comes through as anonymous and
      // any "hidden from guests" student returns 403 / a CCE on the
      // principal cast.
      const token = await getAccessToken();
      const headers: Record<string, string> = token
        ? { Authorization: `Bearer ${token}` }
        : {};

      const profileResponse = await fetch(`${API_URL}${profilePath}`, { headers });

      if (!profileResponse.ok) {
        throw new Error('Failed to load profile');
      }

      const profileData = await profileResponse.json();
      setProfile(profileData);

      const reviewsResponse = await fetch(
        `${API_URL}/api/reviews/user/${userType}/${id}`,
        { headers }
      );

      if (reviewsResponse.ok) {
        const reviewsData = await reviewsResponse.json();
        setReviews(reviewsData);
      }

      const completedJobsResponse = await fetch(
        `${API_URL}/api/users/${userType}/${id}/completed-jobs`,
        { headers }
      );

      if (completedJobsResponse.ok) {
        const completedJobsData = await completedJobsResponse.json();
        setCompletedJobs(completedJobsData);
        if (completedJobsData.length > 0) {
          setSelectedReviewJobId(completedJobsData[0].id);
        }
      }
    } catch (error) {
      console.log(error);
      prettyAlert({ title: 'Could not load profile', message: 'We couldn\'t fetch this user\'s details. Please try again.', kind: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const downloadCV = async () => {
    if (!profile?.cvUrl) return;
    await Linking.openURL(profile.cvUrl);
  };

  /**
   * Pull every JobRequest this business has sent, filter to the ones
   * still PENDING with THIS profile as the target, and stash them on
   * `activeRequests`. Drives the gold banner + the Send→Remove
   * toggle on the action row.
   */
  const loadActiveRequests = async () => {
    if (!id) return;
    try {
      const token = await getAccessToken();
      if (!token) { setActiveRequests([]); return; }
      const res = await fetch(`${API_URL}/api/jobs/my-sent-requests`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) { setActiveRequests([]); return; }
      const data: any[] = await res.json();
      const mine = (Array.isArray(data) ? data : [])
        .filter((r) =>
          String(r.targetUserId) === String(id)
          && String(r.status).toUpperCase() === 'PENDING')
        .map((r) => ({
          id: String(r.id),
          jobId: String(r.jobId),
          jobTitle: String(r.jobTitle ?? 'Job'),
          jobStatus: String(r.jobStatus ?? 'OPEN'),
        }));
      setActiveRequests(mine);
    } catch (err) {
      console.log('loadActiveRequests:', err);
      setActiveRequests([]);
    }
  };

  /**
   * Cancel every PENDING request this business has against the
   * profile. Tapped from the "Remove request" pill in place of the
   * usual Request-for-Job button when activeRequests is non-empty.
   */
  const removeAllRequests = async () => {
    if (activeRequests.length === 0) return;
    const list = activeRequests;
    const confirmed = await prettyAlert({
      title: list.length === 1
        ? 'Remove this job request?'
        : `Remove ${list.length} job requests?`,
      message: list.length === 1
        ? `The invite for "${list[0].jobTitle}" will be withdrawn. The worker will be notified.`
        : 'The invites for every job below will be withdrawn. The worker will be notified for each one.',
      kind: 'warning',
      confirm: true,
      okText: 'Remove request',
      cancelText: 'Keep request',
    });
    if (!confirmed) return;
    try {
      setCancellingRequest(true);
      const token = await getAccessToken();
      if (!token) {
        prettyAlert({
          title: 'Sign in required',
          message: 'Please sign in again to remove this request.',
          kind: 'warning',
        });
        return;
      }
      for (const r of list) {
        const res = await fetch(`${API_URL}/api/jobs/job-requests/${r.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok && res.status !== 204) {
          const raw = await res.text().catch(() => '');
          console.log(
            '[business/search:id] cancel request',
            r.id,
            'HTTP',
            res.status,
            raw,
          );
        }
      }
      await prettyAlert({
        title: 'Request removed',
        message: 'The worker has been notified that the invite is gone.',
        kind: 'success',
      });
      loadActiveRequests();
    } catch (err: any) {
      prettyAlert({
        title: 'Could not remove request',
        message: err?.message || 'Please try again.',
        kind: 'error',
      });
    } finally {
      setCancellingRequest(false);
    }
  };

  const requestForJob = async () => {
    // Open the modal optimistically so the user always sees the
    // "Request for job" surface even if the job-list fetch hits a
    // hiccup. A failed fetch now degrades to the "No open jobs"
    // empty state inside the modal — much friendlier than a red
    // Alert popping up over the page.
    setRequestModalVisible(true);
    setSelectedJobId(null);
    setOpenJobs([]);
    setLoadingOpenJobs(true);

    try {
      const token = await getAccessToken();
      if (!token) {
        // Not signed in — keep the modal showing the empty state
        // (no jobs) and let the user dismiss with the close X. We
        // intentionally don't fire an Alert; if the request flow is
        // gated by auth the user already sees that on other screens.
        return;
      }

      const response = await fetch(`${API_URL}/api/jobs/my-jobs`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        // Treat any non-OK response as "no jobs available". The user
        // doesn't need to see HTTP details — they'll either get the
        // "No open jobs yet" message and a Post a job CTA, or close
        // the modal. Logged for debugging.
        console.log('requestForJob: my-jobs returned', response.status);
        return;
      }

      const data = await response.json();
      const onlyOpenJobs = Array.isArray(data)
        ? data.filter((job: any) => job.status === 'OPEN')
        : [];
      setOpenJobs(onlyOpenJobs);
    } catch (error: any) {
      // Network blip — same as above: fall through to the empty
      // state, no scary alert.
      console.log('requestForJob:', error);
    } finally {
      setLoadingOpenJobs(false);
    }
  };

  const sendJobRequest = async () => {
    if (!selectedJobId || !profile) {
      prettyAlert({ title: 'Select job', message: 'Please select a job first.', kind: 'warning' });
      return;
    }

    try {
      setSendingRequest(true);

      const token = await getAccessToken();
      if (!token) {
        prettyAlert({ title: 'Sign in required', message: 'Please sign in to send a job request.', kind: 'warning' });
        return;
      }

      // Backend expects lowercase 'student' | 'other_user'. userType is
      // sourced from the URL query string and should already be in this
      // form, but normalise defensively in case anything upstream
      // changes the casing.
      const normalisedType = String(userType || 'student').toLowerCase();

      const response = await fetch(
        `${API_URL}/api/jobs/${selectedJobId}/request`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            targetUserId: profile.id,
            targetUserType: normalisedType,
          }),
        },
      );

      if (!response.ok) {
        // Pull out the backend's actual error message so the user
        // sees "A request already exists for this user and job"
        // instead of a generic failure.
        const raw = await response.text().catch(() => '');
        let detail = `HTTP ${response.status}`;
        try {
          const parsed = JSON.parse(raw);
          detail = parsed?.message || parsed?.error || detail;
        } catch {
          if (raw) detail = raw;
        }
        throw new Error(detail);
      }

      // Close the entry modal, reset selection, open the visible
      // success popup. Cross-platform Modal renders the same on web
      // and mobile, unlike Alert.alert which is silently dropped on
      // RN-web in some setups.
      setRequestModalVisible(false);
      setSelectedJobId(null);
      setRequestSentVisible(true);
      // Refresh the active-request list so the gold banner + the
      // "Remove request" toggle appear right away without a manual
      // reload.
      loadActiveRequests();
    } catch (error: any) {
      console.log('sendJobRequest:', error);
      prettyAlert({
        title: 'Could not send request',
        message: error?.message || 'Something went wrong sending the request.',
        kind: 'error',
      });
    } finally {
      setSendingRequest(false);
    }
  };

  const submitReview = async () => {
    if (!profile || !selectedReviewJobId) {
      prettyAlert({ title: 'Select job', message: 'Please select a completed job first.', kind: 'warning' });
      return;
    }

    try {
      setSubmittingReview(true);

      const response = await fetch(`${API_URL}/api/reviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await getAccessToken()}`,
        },
        body: JSON.stringify({
          reviewedUserId: profile.id,
          reviewedUserType: userType,
          jobId: selectedReviewJobId,
          stars: reviewStars,
          comment: reviewComment.trim() || null,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to submit review');
      }

      await prettyAlert({ title: 'Review submitted!', message: 'Thanks for sharing your feedback.', kind: 'success' });
      setReviewModalVisible(false);
      setReviewComment('');
      setReviewStars(5);
      loadProfile();
    } catch (error) {
      console.log(error);
      prettyAlert({ title: 'Could not submit review', message: 'Please try again in a moment.', kind: 'error' });
    } finally {
      setSubmittingReview(false);
    }
  };

  /**
   * Open the report flow. Always routes to the dedicated
   * /business/report page on BOTH web and mobile — same UX the
   * student / other-user roles use for their report buttons.
   */
  const reportUser = () => {
    router.push({
      pathname: '/business/report',
      params: {
        reportedUserId: String(id),
        reportedUserType: String(userType),
      },
    } as any);
  };

  /**
   * Open the review flow. Same as report — always routes to the
   * dedicated /business/review page so the experience is identical
   * to the student-side review flow on every device. The ReviewScreen
   * itself shows the "you don't have a completed job yet" empty state
   * when applicable, so we don't gate the button here.
   */
  const openReviewUser = () => {
    router.push({
      pathname: '/business/review',
      params: {
        reviewedUserId: String(id),
        reviewedUserType: String(userType),
        viewer: 'business',
      },
    } as any);
  };

  const submitReport = async () => {
    try {
      setSubmittingReport(true);
      const token = await getAccessToken();
      const res = await fetch(`${API_URL}/api/reports`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reportedUserId: id,
          // Backend's SubmitReportRequest expects 'student' | 'other_user' |
          // 'business' as the reportedUserType. We have it as `userType` —
          // pass through.
          reportedUserType: userType,
          reason: reportReason,
          description: reportDescription.trim() || null,
        }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || 'Could not submit report.');
      }
      // Close the report-entry modal, reset its inputs, and open the
      // success confirmation popup. Cross-platform Modal renders
      // identically on web + mobile, unlike Alert.alert.
      setReportModalVisible(false);
      setReportReason('inappropriate_behavior');
      setReportDescription('');
      setReportDoneVisible(true);
    } catch (err: any) {
      prettyAlert({
        title: 'Could not submit report',
        message: err?.message || 'Something went wrong. Please try again.',
        kind: 'error',
      });
    } finally {
      setSubmittingReport(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#FF0A6C" />
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={styles.center}>
        <Text style={styles.emptyText}>Profile not found.</Text>
      </View>
    );
  }

  const hasCompletedTogether = completedJobs.length > 0;
  const selectedReviewJob =
    completedJobs.find((job) => job.id === selectedReviewJobId) ||
    completedJobs[0];

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        {/* TOP ROW — pink back-icon pill + pink role chip on the same
            line, matching app/business/profile.tsx and the rest of the
            profile pages in the app. Replaces the plain "← Back to
            Search" link so this screen reads as part of the same
            visual family as every other profile page. */}
        <View style={styles.topRow}>
          <Pressable
            style={({ pressed }) => [
              styles.topBackButton,
              pressed && { opacity: 0.85 },
            ]}
            onPress={() => router.back()}
            accessibilityLabel="Back to search"
          >
            <Ionicons name="chevron-back" size={20} color="#FF0A6C" />
          </Pressable>
          <View style={styles.headerChip}>
            <Ionicons
              name={userType === 'student' ? 'school-outline' : 'person-outline'}
              size={12}
              color="#FF0A6C"
            />
            <Text style={styles.headerChipText}>
              {userType === 'student' ? 'Student profile' : 'Skilled user profile'}
            </Text>
          </View>
        </View>

        {/* Gold "already requested" banner — only when this business has
            one or more PENDING job requests targeting this profile. The
            user asked for the banner to be GOLD so it visually marks
            the page as "you've already invited this person". Tapping
            the linked text scrolls them straight to the Remove action. */}
        {activeRequests.length > 0 ? (
          <View style={styles.requestedBanner}>
            <View style={styles.requestedBannerIconBox}>
              <Ionicons name="paper-plane" size={14} color="#7A4A00" />
            </View>
            <Text style={styles.requestedBannerText}>
              {activeRequests.length === 1
                ? <>You have requested this {userType === 'student' ? 'student' : 'user'} for <Text style={styles.requestedBannerStrong}>{activeRequests[0].jobTitle}</Text>. Tap <Text style={styles.requestedBannerStrong}>Remove request</Text> below to withdraw.</>
                : <>You have requested this {userType === 'student' ? 'student' : 'user'} for <Text style={styles.requestedBannerStrong}>{activeRequests.length} jobs</Text>. Tap <Text style={styles.requestedBannerStrong}>Remove request</Text> below to withdraw them all.</>}
            </Text>
          </View>
        ) : null}

        {/* Action row — pink-pill actions sit right under the topRow,
            mirroring the student-side `/student/businesses/[id]` page.
            Four pills: Request for Job / Remove request (filled pink,
            primary — toggles based on whether a pending invite already
            exists), Leave a review, Job history, Report. */}
        <View style={styles.actionRow}>
          {activeRequests.length > 0 ? (
            <Pressable
              style={({ pressed }) => [
                styles.actionRemove,
                pressed && { opacity: 0.9 },
                cancellingRequest && { opacity: 0.7 },
              ]}
              onPress={removeAllRequests}
              disabled={cancellingRequest}
            >
              <Ionicons
                name={cancellingRequest ? 'time-outline' : 'close-circle-outline'}
                size={14}
                color="#7A4A00"
              />
              <Text style={styles.actionRemoveText}>
                {cancellingRequest
                  ? 'Removing…'
                  : activeRequests.length === 1
                  ? 'Remove request'
                  : `Remove ${activeRequests.length} requests`}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              style={({ pressed }) => [
                styles.actionPrimary,
                pressed && { opacity: 0.9 },
              ]}
              onPress={requestForJob}
            >
              <Ionicons name="briefcase-outline" size={14} color="#FFFFFF" />
              <Text style={styles.actionPrimaryText}>Request for Job</Text>
            </Pressable>
          )}

          {/* Leave-a-review is ALWAYS visible — the dedicated
              /business/review page handles the "no completed job yet"
              case with its own friendly empty-state card. Gating it
              client-side here just hid the button until the user
              finished a job, which felt like a missing feature. */}
          <Pressable
            style={({ pressed }) => [
              styles.actionPrimary,
              pressed && { opacity: 0.9 },
            ]}
            onPress={openReviewUser}
          >
            <Ionicons name="star-outline" size={14} color="#FFFFFF" />
            <Text style={styles.actionPrimaryText}>Leave a review</Text>
          </Pressable>

          {/* Job history — every job this worker has been assigned to
              (in progress + completed), across every business. Helps
              the business vet a candidate before sending a request. */}
          <Pressable
            style={({ pressed }) => [
              styles.actionPrimary,
              pressed && { opacity: 0.9 },
            ]}
            onPress={() =>
              router.push({
                pathname: '/business/search/job-history',
                params: {
                  userId: String(id),
                  userType: String(userType),
                  userName: profile
                    ? `${profile.firstName} ${profile.lastName}`
                    : '',
                },
              } as any)
            }
          >
            <Ionicons name="time-outline" size={14} color="#FFFFFF" />
            <Text style={styles.actionPrimaryText}>Job history</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.actionReport,
              pressed && { opacity: 0.9 },
            ]}
            onPress={reportUser}
          >
            <Ionicons name="flag-outline" size={14} color="#DC2626" />
            <Text style={styles.actionReportText}>
              Report {userType === 'student' ? 'student' : 'user'}
            </Text>
          </Pressable>
        </View>

        {/* HERO — same compact pink-accent header as the business's own
            profile page (app/business/profile.tsx). A short pink wash
            strip behind the top of the card + a horizontal row of
            avatar / name / chips. */}
        <View style={styles.hero}>
          <View style={styles.heroAccent} pointerEvents="none" />
          <View style={styles.heroRow}>
            {profile.avatarUrl ? (
              <Pressable
                onPress={() =>
                  setViewer({
                    visible: true,
                    url: profile.avatarUrl,
                    kind: 'avatar',
                    title: 'Profile photo',
                  })
                }
                style={({ pressed }) => [pressed && { opacity: 0.85 }]}
                accessibilityLabel="Open profile photo"
              >
                <Image source={{ uri: profile.avatarUrl }} style={styles.avatar} />
                <View style={styles.avatarBadge} pointerEvents="none">
                  <Ionicons name="expand-outline" size={10} color="#FFFFFF" />
                </View>
              </Pressable>
            ) : (
              <View style={styles.avatarFallback}>
                <Text style={styles.avatarText}>
                  {profile.firstName.charAt(0)}
                  {profile.lastName.charAt(0)}
                </Text>
              </View>
            )}

            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.heroName} numberOfLines={2}>
                {profile.firstName} {profile.lastName}
              </Text>
              {profile.city ? (
                <View style={styles.heroLine}>
                  <Ionicons
                    name="location-outline"
                    size={13}
                    color="#6B7280"
                  />
                  <Text style={styles.heroLineText}>
                    {profile.city}
                    {profile.country ? `, ${profile.country}` : ''}
                  </Text>
                </View>
              ) : null}
              <View style={styles.heroChipRow}>
                <View style={styles.heroRoleBadge}>
                  <Text style={styles.heroRoleBadgeText}>
                    {userType === 'student' ? 'Student' : 'Skilled user'}
                  </Text>
                </View>
                {profile.averageStars != null ? (
                  // Clickable rating → opens this worker's reviews
                  // page in read-only mode (no Received/I-gave tabs,
                  // since the id won't match the signed-in business).
                  <Pressable
                    style={({ pressed }) => [
                      styles.heroRatingPill,
                      pressed && { opacity: 0.85 },
                    ]}
                    onPress={() =>
                      router.push(`/reviews/${userType}/${profile.id}` as any)
                    }
                    accessibilityRole="button"
                    accessibilityLabel="View all reviews for this profile"
                  >
                    <Ionicons name="star" size={11} color="#FF0A6C" />
                    <Text style={styles.heroRatingText}>
                      {Number(profile.averageStars).toFixed(1)}
                      {' · '}
                      {profile.reviewCount || 0} reviews
                    </Text>
                    <Ionicons name="chevron-forward" size={10} color="#FF0A6C" />
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>
        </View>

        {profile.bio ? (
          <Section icon="document-text-outline" title="About">
            <Text style={styles.paragraph}>{profile.bio}</Text>
          </Section>
        ) : null}

        {/* OTHER_USER layout (web request):
              Row 1: [Identity] | [Location]
              Row 2: [Work     ] | [Documents]
            Work's two chips render in a single row instead of
            Occupation full-width on top. Identity's email + phone
            also live on a single chip row now so the card stays
            short and reads side-by-side with Location.

            STUDENT layout is unchanged (Identity + Location stacked
            on the left, Education + Documents on the right) because
            students have far more chips to display. */}
        {userType === 'student' ? (
          <View style={styles.twoColRow}>
            <View style={styles.halfCol}>
              <Section icon="person-outline" title="Identity">
                <View style={styles.chipGrid}>
                  <Chip label="Email" value={profile.email} full />
                  <Chip label="Phone" value={profile.phone} full />
                  <Chip label="Date of Birth" value={profile.dateOfBirth} />
                  <Chip label="Gender" value={formatText(profile.gender)} />
                </View>
              </Section>

              <Section icon="location-outline" title="Location">
                <View style={styles.chipGrid}>
                  <Chip label="Country" value={profile.country} />
                  <Chip label="City" value={profile.city} />
                  <Chip label="Postal Code" value={profile.postalCode} />
                  <Chip label="Address" value={profile.address} />
                </View>
              </Section>
            </View>

            <View style={styles.halfCol}>
              <Section icon="school-outline" title="Education">
                <View style={styles.chipGrid}>
                  <Chip label="University" value={profile.universityName} full />
                  <Chip label="Field of Study" value={profile.fieldOfStudy} full />
                  <Chip label="Degree Level" value={formatText(profile.degreeLevel)} />
                  <Chip label="Enrolled" value={profile.enrollmentYear?.toString()} />
                  <Chip label="Graduating" value={profile.graduationYear?.toString()} />
                </View>
              </Section>

              <Section icon="document-attach-outline" title="Documents">
                <View style={styles.docTilesRow}>
                  <DocTile
                    label="Student Card"
                    icon="card-outline"
                    url={profile.studentCardUrl ?? null}
                    onOpen={(url) =>
                      setViewer({
                        visible: true,
                        url,
                        kind: 'image',
                        title: 'Student card',
                        downloadName: 'student-card',
                      })
                    }
                  />
                  <DocTile
                    label="CV"
                    icon="document-text-outline"
                    url={profile.cvUrl ?? null}
                    onOpen={(url) =>
                      setViewer({
                        visible: true,
                        url,
                        kind: 'pdf',
                        title: 'CV',
                        downloadName: `${profile.firstName}-${profile.lastName}-CV.pdf`,
                      })
                    }
                  />
                </View>
              </Section>
            </View>
          </View>
        ) : (
          <>
            {/* Row 1 — Identity (email + phone in one row) and
                Location side-by-side. */}
            <View style={styles.twoColRow}>
              <View style={styles.halfCol}>
                <Section icon="person-outline" title="Identity">
                  <View style={styles.chipGrid}>
                    {/* Email + phone now share a row: neither is `full`
                        so the chipGrid wraps them two-up on web. */}
                    <Chip label="Email" value={profile.email} />
                    <Chip label="Phone" value={profile.phone} />
                    <Chip label="Date of Birth" value={profile.dateOfBirth} />
                    <Chip label="Gender" value={formatText(profile.gender)} />
                  </View>
                </Section>
              </View>

              <View style={styles.halfCol}>
                <Section icon="location-outline" title="Location">
                  <View style={styles.chipGrid}>
                    <Chip label="Country" value={profile.country} />
                    <Chip label="City" value={profile.city} />
                    <Chip label="Postal Code" value={profile.postalCode} />
                    <Chip label="Address" value={profile.address} />
                  </View>
                </Section>
              </View>
            </View>

            {/* Row 2 — Work and Documents side-by-side. Work's two
                chips render inline (Occupation no longer `full`)
                so the card stays compact alongside Documents. */}
            <View style={styles.twoColRow}>
              <View style={styles.halfCol}>
                <Section icon="briefcase-outline" title="Work">
                  <View style={styles.chipGrid}>
                    <Chip label="Occupation" value={profile.occupation} />
                    <Chip
                      label="Experience"
                      value={
                        profile.workExperienceYears != null
                          ? `${profile.workExperienceYears} years`
                          : null
                      }
                    />
                  </View>
                </Section>
              </View>

              <View style={styles.halfCol}>
                <Section icon="document-attach-outline" title="Documents">
                  <View style={styles.docTilesRow}>
                    <DocTile
                      label="CV"
                      icon="document-text-outline"
                      url={profile.cvUrl ?? null}
                      onOpen={(url) =>
                        setViewer({
                          visible: true,
                          url,
                          kind: 'pdf',
                          title: 'CV',
                          downloadName: `${profile.firstName}-${profile.lastName}-CV.pdf`,
                        })
                      }
                    />
                  </View>
                </Section>
              </View>
            </View>
          </>
        )}

        <Section icon="ribbon-outline" title="Skills">
          {profile.skills.length === 0 ? (
            <Text style={styles.emptyText}>No skills added.</Text>
          ) : (
            <View style={styles.skillsWrap}>
              {profile.skills.map((skill) => (
                <View key={skill.id} style={styles.skillTag}>
                  <Text style={styles.skillTagText}>
                    {skill.name}
                    {skill.proficiencyLevel
                      ? ` · ${skill.proficiencyLevel}`
                      : ''}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </Section>

        {/* Inline reviews list removed — per spec they should only
            appear behind the "View all reviews" pill near the top of
            the page (which routes to /reviews/{userType}/{id}). The
            stars summary + count remain visible up there. */}

        {completedJobs.length > 0 ? (
          <Section
            icon="checkmark-done-outline"
            title={`Completed jobs together (${completedJobs.length})`}
          >
            <View style={styles.list}>
              {completedJobs.map((job) => (
                <View key={job.id} style={styles.jobCard}>
                  <Text style={styles.jobTitle}>{job.title}</Text>
                  <Text style={styles.jobDate}>
                    Completed {formatDate(job.completedAt)}
                  </Text>
                </View>
              ))}
            </View>
          </Section>
        ) : null}

        {/* The page-bottom button row has been moved up just under
            the topRow (see the `actionRow` block earlier in this
            render). Keeping a bottom row too would duplicate the same
            three actions; instead we leave a thin bottom-padding
            spacer so the last Section card has breathing room above
            the safe-area inset. */}
        <View style={{ height: 12 }} />

        <Modal
          visible={requestModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setRequestModalVisible(false)}
        >
          {/* The whole popup is rendered inside a single ScrollView so
              the content always fits AND the Cancel + Send Request
              buttons can never get pushed outside the white card on
              either web or mobile — the previous View-as-modalCard
              was clipping the bottom on web. */}
          <View style={styles.modalOverlay}>
            <ScrollView
              style={styles.modalCard}
              contentContainerStyle={styles.modalCardContent}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              // nestedScrollEnabled lets the modal ScrollView
              // actually accept swipe gestures inside the RN Modal
              // wrapper on Android. bounces={true} (default) makes
              // the iOS rubber-band reveal the very bottom row
              // (Submit / Send Request) reliably — the previous
              // bounces=false was cutting off the last 1-2 rows for
              // some users.
              nestedScrollEnabled
              alwaysBounceVertical
            >
              <View style={styles.modalHeader}>
                <View style={styles.modalHeaderIcon}>
                  <Ionicons name="briefcase" size={18} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>Request for job</Text>
                  <Text style={styles.modalSubtitleSmall}>
                    {profile.firstName} {profile.lastName}
                  </Text>
                </View>
                {/* Top-right X — quickest way to dismiss the modal,
                    especially when the body is showing the "No open
                    jobs" empty state and the user just wants out. */}
                <Pressable
                  style={styles.modalCloseBtn}
                  onPress={() => {
                    setRequestModalVisible(false);
                    setSelectedJobId(null);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  hitSlop={8}
                >
                  <Ionicons name="close" size={20} color="#FF0A6C" />
                </Pressable>
              </View>

              <Text style={styles.modalSubtitle}>
                Pick the open role you'd like to consider them for.
              </Text>

              {loadingOpenJobs ? (
                <ActivityIndicator color="#FF0A6C" />
              ) : openJobs.length === 0 ? (
                <View style={styles.emptyOpenJobs}>
                  <Ionicons name="briefcase-outline" size={26} color="#FF0A6C" />
                  <Text style={styles.emptyOpenJobsTitle}>
                    No open jobs yet
                  </Text>
                  <Text style={styles.emptyText}>
                    You need at least one open job before you can request a
                    worker for it.
                  </Text>
                  <Pressable
                    style={styles.emptyOpenJobsButton}
                    onPress={() => {
                      setRequestModalVisible(false);
                      router.push('/business/jobs/post' as any);
                    }}
                  >
                    <Text style={styles.emptyOpenJobsButtonText}>
                      Post a job
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.modalJobList}>
                  {openJobs.map((job) => {
                    const selected = selectedJobId === job.id;

                    return (
                      <Pressable
                        key={job.id}
                        style={[
                          styles.modalJobCard,
                          selected && styles.modalJobCardSelected,
                        ]}
                        onPress={() => setSelectedJobId(job.id)}
                      >
                        <Text style={styles.modalJobTitle}>{job.title}</Text>

                        <Text style={styles.modalJobInfo}>
                          {job.isRemote ? 'Remote' : job.location || 'No location'}
                        </Text>

                        <Text style={styles.modalJobInfo}>
                          {job.wageAmount} {job.currency || 'EUR'} /{' '}
                          {formatText(job.wageType)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <View style={styles.modalButtons}>
                <Pressable
                  style={styles.modalCancelButton}
                  onPress={() => {
                    setRequestModalVisible(false);
                    setSelectedJobId(null);
                  }}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>

                <Pressable
                  style={[
                    styles.modalSendButton,
                    (!selectedJobId || sendingRequest) && styles.disabledButton,
                  ]}
                  disabled={!selectedJobId || sendingRequest}
                  onPress={sendJobRequest}
                >
                  {sendingRequest ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.modalSendText}>Send Request</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </Modal>

        <Modal
          visible={reviewModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setReviewModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <ScrollView
              style={styles.modalCard}
              contentContainerStyle={styles.modalCardContent}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              // nestedScrollEnabled lets the modal ScrollView
              // actually accept swipe gestures inside the RN Modal
              // wrapper on Android. bounces={true} (default) makes
              // the iOS rubber-band reveal the very bottom row
              // (Submit / Send Request) reliably — the previous
              // bounces=false was cutting off the last 1-2 rows for
              // some users.
              nestedScrollEnabled
              alwaysBounceVertical
            >
              <Text style={styles.modalTitle}>Leave a Review</Text>

              <Text style={styles.modalSubtitle}>
                Job: {selectedReviewJob?.title || 'Completed job'}
              </Text>

              <Text style={styles.modalSubtitle}>
                Reviewing: {profile.firstName} {profile.lastName}
              </Text>

              {completedJobs.length > 1 && (
                <View style={styles.modalJobList}>
                  {completedJobs.map((job) => {
                    const selected = selectedReviewJobId === job.id;

                    return (
                      <Pressable
                        key={job.id}
                        style={[
                          styles.modalJobCard,
                          selected && styles.modalJobCardSelected,
                        ]}
                        onPress={() => setSelectedReviewJobId(job.id)}
                      >
                        <Text style={styles.modalJobTitle}>{job.title}</Text>
                        <Text style={styles.modalJobInfo}>
                          Completed {formatDate(job.completedAt)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <View style={styles.starSelector}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Pressable key={star} onPress={() => setReviewStars(star)}>
                    <Text
                      style={[
                        styles.starButton,
                        star <= reviewStars && styles.starButtonActive,
                      ]}
                    >
                      ★
                    </Text>
                  </Pressable>
                ))}
              </View>

              <TextInput
                style={styles.commentInput}
                placeholder="Write a comment (optional)"
                multiline
                textAlignVertical="top"
                value={reviewComment}
                onChangeText={setReviewComment}
              />

              <View style={styles.modalButtons}>
                <Pressable
                  style={styles.modalCancelButton}
                  onPress={() => {
                    setReviewModalVisible(false);
                    setReviewComment('');
                    setReviewStars(5);
                  }}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>

                <Pressable
                  style={[
                    styles.modalSendButton,
                    submittingReview && styles.disabledButton,
                  ]}
                  disabled={submittingReview}
                  onPress={submitReview}
                >
                  {submittingReview ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.modalSendText}>Submit Review</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </Modal>

        {/* ── Report user modal ────────────────────────────────────────── */}
        <Modal
          visible={reportModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setReportModalVisible(false)}
        >
          {/* The whole popup is rendered inside a single ScrollView so
              the content (header + reasons + textarea + actions) is
              always there regardless of viewport height. On a tall
              phone everything is visible without scrolling; on a
              short one the user can swipe inside the popup. This is
              the simplest layout that works identically on web and
              every phone — the previous flex:1 ScrollView nested
              inside flexShrink:1 modalCard was collapsing to 0
              height on iOS and rendering the popup empty (the user's
              "all infos are deleted" screenshot). */}
          <View style={styles.modalOverlay}>
            {/* New structure: the modalCard is now a fixed-height
                container. Inside, a ScrollView holds the header +
                reasons + textarea, and the Cancel + Submit row sits
                OUTSIDE the ScrollView as a pinned footer. That way
                the action buttons are ALWAYS visible at the bottom
                of the popup — they can't be scrolled past or hidden
                below the screen, which was the root cause of the
                "last 2 buttons aren't showing" report. */}
            <View
              style={[
                styles.modalCard,
                !isWeb && styles.modalCardMobileTall,
              ]}
            >
              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalCardContent}
                showsVerticalScrollIndicator
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
              >
                <View style={styles.modalHeader}>
                  <View
                    style={[
                      styles.modalHeaderIcon,
                      { backgroundColor: '#DC2626' },
                    ]}
                  >
                    <Ionicons name="flag" size={18} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalTitle}>Report user</Text>
                    {isWeb ? (
                      <Text style={styles.modalSubtitleSmall}>
                        Sent to our trust &amp; safety team
                      </Text>
                    ) : null}
                  </View>
                </View>

                {isWeb ? (
                  <Text style={styles.modalSub}>
                    Tell us what's wrong with this account. Reports are
                    reviewed by our team.
                  </Text>
                ) : null}

                <Text style={styles.modalLabel}>Reason</Text>
                {[
                  { key: 'inappropriate_behavior', label: 'Inappropriate behavior' },
                  { key: 'fraud', label: 'Fraud' },
                  { key: 'spam', label: 'Spam' },
                  { key: 'harassment', label: 'Harassment' },
                  { key: 'fake_account', label: 'Fake account' },
                  { key: 'other', label: 'Other' },
                ].map((r) => (
                  <Pressable
                    key={r.key}
                    style={[
                      styles.reasonRow,
                      reportReason === r.key && styles.reasonRowActive,
                    ]}
                    onPress={() => setReportReason(r.key)}
                  >
                    <View
                      style={[
                        styles.radio,
                        reportReason === r.key && styles.radioActive,
                      ]}
                    />
                    <Text style={styles.reasonText}>{r.label}</Text>
                  </Pressable>
                ))}

                <Text style={[styles.modalLabel, { marginTop: isWeb ? 8 : 4 }]}>
                  Details (optional)
                </Text>
                <TextInput
                  style={[styles.commentInput, { height: isWeb ? 64 : 48 }]}
                  placeholder="Anything our team should know"
                  multiline
                  value={reportDescription}
                  onChangeText={setReportDescription}
                />
              </ScrollView>

              {/* PINNED FOOTER — outside the ScrollView so it never
                  scrolls. Always visible at the bottom of the
                  modal card. */}
              <View style={styles.modalActions}>
                <Pressable
                  style={styles.modalCancel}
                  onPress={() => setReportModalVisible(false)}
                  disabled={submittingReport}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.modalSubmit,
                    submittingReport && { opacity: 0.6 },
                  ]}
                  onPress={submitReport}
                  disabled={submittingReport}
                >
                  {submittingReport ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.modalSubmitText}>Submit report</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>

        {/* ── Report submitted confirmation ──────────────────────────
            Custom in-app success popup. RN's Alert.alert is silently
            unavailable on RN-web in some setups, so the user had no
            idea their report went through. A real Modal renders the
            same way on every platform. */}
        <Modal
          visible={reportDoneVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setReportDoneVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.reportDoneCard}>
              <View style={styles.reportDoneIcon}>
                <Ionicons name="checkmark" size={26} color="#FFFFFF" />
              </View>
              <Text style={styles.reportDoneTitle}>Report submitted</Text>
              <Text style={styles.reportDoneSub}>
                Thanks — our trust &amp; safety team will review this
                account.
              </Text>
              <Pressable
                style={styles.reportDoneButton}
                onPress={() => setReportDoneVisible(false)}
              >
                <Text style={styles.reportDoneButtonText}>OK</Text>
              </Pressable>
            </View>
          </View>
        </Modal>

        {/* ── Job request sent confirmation ──────────────────────────
            Cross-platform success popup for the Request-for-Job flow,
            same pattern as the Report-submitted one above. */}
        <Modal
          visible={requestSentVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setRequestSentVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.reportDoneCard}>
              <View style={styles.reportDoneIcon}>
                <Ionicons name="checkmark" size={26} color="#FFFFFF" />
              </View>
              <Text style={styles.reportDoneTitle}>Request sent</Text>
              <Text style={styles.reportDoneSub}>
                {profile?.firstName
                  ? `${profile.firstName} will see the request in their notifications.`
                  : 'The user will see the request in their notifications.'}
              </Text>
              <Pressable
                style={styles.reportDoneButton}
                onPress={() => setRequestSentVisible(false)}
              >
                <Text style={styles.reportDoneButtonText}>OK</Text>
              </Pressable>
            </View>
          </View>
        </Modal>

        {/* In-app media viewer — pops when avatar / student card / CV tapped. */}
        <MediaViewer
          visible={viewer.visible}
          url={viewer.url}
          kind={viewer.kind}
          title={viewer.title}
          downloadName={viewer.downloadName}
          onClose={closeViewer}
        />
      </View>
    </ScrollView>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoItem}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

/** Document tile — pink-filled when present, muted "Not provided" when
 *  empty. Tapping calls onOpen so the parent can pop an in-app
 *  MediaViewer (image preview for student card, PDF for CV). */
function DocTile({
  label,
  icon,
  url,
  onOpen,
}: {
  label: string;
  icon: keyof typeof import('@expo/vector-icons').Ionicons.glyphMap;
  url: string | null;
  onOpen?: (url: string) => void;
}) {
  if (url) {
    return (
      <Pressable
        style={({ pressed }) => [
          styles.docTile,
          styles.docTileActive,
          pressed && { opacity: 0.88 },
        ]}
        onPress={() => (onOpen ? onOpen(url) : Linking.openURL(url))}
        accessibilityLabel={`Open ${label}`}
      >
        <View style={styles.docTileIconActive}>
          <Ionicons name={icon} size={16} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={styles.docTileLabelActive}>{label}</Text>
          <Text style={styles.docTileSubActive} numberOfLines={1}>Tap to open</Text>
        </View>
        <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
      </Pressable>
    );
  }
  return (
    <View style={[styles.docTile, styles.docTileEmpty]}>
      <View style={styles.docTileIconEmpty}>
        <Ionicons name={icon} size={16} color="#9CA3AF" />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={styles.docTileLabel}>{label}</Text>
        <Text style={styles.docTileSubEmpty}>Not provided</Text>
      </View>
    </View>
  );
}

/**
 * Icon-headed section card. Matches every other profile screen in the app
 * so this page renders with the same chrome.
 */
function Section({
  icon,
  title,
  children,
}: {
  icon: keyof typeof import('@expo/vector-icons').Ionicons.glyphMap;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionIconBox}>
          <Ionicons name={icon} size={15} color="#FF0A6C" />
        </View>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View>{children}</View>
    </View>
  );
}

/**
 * Pink-bordered chip that always renders its slot — empty values show a
 * muted dash. Matches the Chip used on every other profile page so this
 * screen feels like the same family.
 */
function Chip({
  label,
  value,
  full,
}: {
  label: string;
  value?: string | number | null;
  full?: boolean;
}) {
  const hasValue = value !== null && value !== undefined && value !== '';
  return (
    <View style={[styles.fieldChip, full && styles.fieldChipFull]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text
        style={[
          styles.fieldValue,
          !hasValue && styles.fieldValueEmpty,
        ]}
        numberOfLines={3}
      >
        {hasValue ? String(value) : '—'}
      </Text>
    </View>
  );
}

function formatText(text: string | null | undefined): string {
  // Guard against null/undefined — some callers pass profile fields that
  // come back as null from the public endpoint (gender, degreeLevel,
  // wageType on jobs with no value). Without this guard the chip
  // renderers crashed with "Cannot read properties of null".
  if (text == null) return '';
  return String(text)
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatDate(date: string) {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString();
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFF7FB' },
  // Mobile padding trimmed (was 18) so the page edges read tighter and
  // the section cards have a bit more horizontal real estate — same
  // rhythm as other profile pages. Web keeps its roomy 35.
  content: { padding: isWeb ? 35 : 14, alignItems: 'center' },
  center: {
    flex: 1,
    backgroundColor: '#FFF7FB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Outer wrapper is now a layout container only — the inner section
  // cards (white, pink-accented) carry the visual weight. Without this
  // we'd have white-on-white nested cards which looks heavy.
  card: {
    width: '100%',
    maxWidth: 1100,
    backgroundColor: 'transparent',
    padding: 0,
    // Vertical rhythm between the topRow / hero / section cards.
    // WEB keeps the established roomy 14px gap so the grouping &
    // height proportions the user liked aren't disturbed. MOBILE
    // tightens further (8 → 6) so containers sit closer together —
    // matches the request to leave less space between containers
    // without ruining the web layout.
    gap: isWeb ? 14 : 6,
  },
  // Pink back-icon pill — mirrors app/business/profile.tsx / the post
  // -job page / every other "back inside the card" pattern.
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  topBackButton: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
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
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  headerChipText: { color: '#FF0A6C', fontWeight: '900', fontSize: 11 },
  // Kept for any legacy reference — the page no longer renders these
  // but removing them entirely would break any sub-component that
  // imports the style sheet by name.
  backButton: { marginBottom: 12, alignSelf: 'flex-start' },
  backText: { color: '#FF0A6C', fontWeight: '900', fontSize: 13 },
  // Hero card — matches app/business/profile.tsx so the student profile
  // a business sees during search reads as part of the same visual
  // family as the business's own profile. Pink wash strip behind the
  // top portion, single horizontal row with avatar + name + chips.
  hero: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: isWeb ? 18 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
    position: 'relative',
    overflow: 'hidden',
  },
  heroAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 76,
    backgroundColor: '#FFF0F6',
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    position: 'relative',
  },
  avatarFallback: {
    width: 74,
    height: 74,
    borderRadius: 22,
    backgroundColor: '#FFF0F6',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Tuned to match student/businesses/[id]'s hero title exactly so this
  // page reads as part of the same profile family — same font sizes,
  // same weights, no custom lineHeight (default lineHeight gives a
  // single-line name room to breathe and a 2-line name doesn't look
  // cramped on a phone).
  heroName: {
    fontSize: isWeb ? 24 : 20,
    fontWeight: '900',
    color: '#100525',
  },
  heroLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  heroLineText: { fontSize: 12, color: '#6B7280', fontWeight: '700' },
  heroChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  heroRoleBadge: {
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroRoleBadgeText: { fontSize: 11, color: '#FF0A6C', fontWeight: '900' },
  heroRatingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroRatingText: { fontSize: 11, color: '#100525', fontWeight: '800' },
  ratingPill: {
    marginTop: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  ratingPillText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#FF0A6C',
  },

  /* Two-column row + chip grid — same as the other profile pages so the
     screens visually match. Stacks on phones. Gap + marginTop shrink on
     mobile so the two halves don't sprawl with whitespace between every
     card — preserves the roomy web layout the user wanted to keep. */
  twoColRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: isWeb ? 12 : 8,
    alignItems: 'flex-start',
    marginTop: isWeb ? 12 : 0,
  },
  halfCol: {
    flexBasis: '49%',
    flexGrow: 1,
    minWidth: 320,
    // Inner spacing between the section cards stacked in each column.
    // Mobile = 8 (tighter), web = 12 (preserved).
    gap: isWeb ? 12 : 8,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  fieldChip: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
    minHeight: 48,
    justifyContent: 'center',
    gap: 2,
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 140,
  },
  fieldChipFull: { flexBasis: '100%', minWidth: '100%' },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  fieldValue: {
    fontSize: 13,
    fontWeight: '800',
    color: '#100525',
  },
  fieldValueEmpty: {
    color: '#C2C5D1',
    fontWeight: '700',
  },
  // CV "Open" pink pill — same pattern as the "Open document" CTAs in
  // the other profile pages.
  cvButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#FF0A6C',
  },
  cvButtonText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '900',
  },
  profileTop: {
    flexDirection: isWeb ? 'row' : 'column',
    alignItems: isWeb ? 'center' : 'flex-start',
    gap: 18,
    marginBottom: 26,
  },
  // Compact 74x74 rounded-square avatar matching the business's own
  // profile header. White ring keeps it readable when overlapping the
  // pink heroAccent strip behind.
  avatar: {
    width: 74,
    height: 74,
    borderRadius: 22,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  avatarBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FF0A6C',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  /* ── Document tiles (same shape as student / other-user profile) ── */
  docTilesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  // Student card + CV tiles always sit two-up. Dropped the 200-px
  // minWidth → 140 so two tiles can fit on a 360-px phone instead of
  // wrapping to one-up.
  docTile: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  docTileActive: { backgroundColor: '#FF0A6C' },
  docTileEmpty: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  docTileIconActive: {
    width: 30, height: 30, borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center', justifyContent: 'center',
  },
  docTileIconEmpty: {
    width: 30, height: 30, borderRadius: 9,
    backgroundColor: '#F1F1F6',
    alignItems: 'center', justifyContent: 'center',
  },
  docTileLabel: {
    fontSize: 11.5, fontWeight: '900',
    color: '#100525',
    textTransform: 'uppercase', letterSpacing: 0.4,
  },
  docTileLabelActive: {
    fontSize: 11.5, fontWeight: '900',
    color: '#FFFFFF',
    textTransform: 'uppercase', letterSpacing: 0.4,
  },
  docTileSubActive: { fontSize: 11, color: 'rgba(255,255,255,0.85)', fontWeight: '700' },
  docTileSubEmpty: { fontSize: 11, color: '#9CA3AF', fontWeight: '700' },
  avatarPlaceholder: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#FF0A6C', fontSize: 28, fontWeight: '900' },
  profileInfo: { flex: 1 },
  name: { fontSize: 30, fontWeight: '900', color: '#100525' },
  email: { marginTop: 6, color: '#555', fontWeight: '700' },
  location: { marginTop: 6, color: '#777', fontWeight: '700' },
  // Section card — same chrome as every other profile page (own profile,
  // guest business, admin user-detail). Each section is a white card with
  // a pink icon tile + title at the top, with a subtle border-bottom
  // divider under the header.
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 16 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
    // Section margin is now 0 on mobile — the outer card's `gap` (6 on
    // mobile) is the single source of vertical rhythm so we don't end
    // up with double-spacing between cards. Web keeps the 8px margin
    // so the established grouping/heights aren't disturbed.
    marginTop: isWeb ? 8 : 0,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F1F6',
  },
  sectionIconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#100525',
  },
  paragraph: {
    color: '#444',
    fontSize: 15,
    lineHeight: 23,
    fontWeight: '500',
  },
  infoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 10 },
  infoItem: {
    width: isWeb ? '31.8%' : '100%',
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 16,
    padding: 14,
  },
  infoLabel: {
    color: '#777',
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 6,
  },
  infoValue: { color: '#100525', fontSize: 15, fontWeight: '900' },
  downloadButton: {
    marginTop: 22,
    alignSelf: 'flex-start',
    backgroundColor: '#FF0A6C',
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 15,
  },
  downloadText: { color: '#FFFFFF', fontWeight: '900' },
  skillsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  skillTag: {
    backgroundColor: '#FFF0F6',
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: 20,
  },
  skillTagText: { color: '#FF0A6C', fontWeight: '800' },
  stars: { fontSize: 18, fontWeight: '900', color: '#100525' },
  reviewCount: { marginTop: 4, color: '#777', fontWeight: '700' },
  list: { gap: 12, marginTop: 12 },
  reviewCard: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 16,
    padding: 14,
  },
  reviewStars: { color: '#100525', fontWeight: '900', marginBottom: 6 },
  reviewComment: { color: '#444', fontWeight: '500', lineHeight: 22 },
  reviewMeta: {
    color: '#777',
    fontWeight: '700',
    marginTop: 8,
    fontSize: 12,
  },
  jobCard: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 16,
    padding: 14,
  },
  jobTitle: { color: '#100525', fontWeight: '900', fontSize: 15 },
  jobDate: { marginTop: 6, color: '#777', fontWeight: '700' },
  emptyText: { color: '#777', fontWeight: '700' },
  // Action button row — Request / Review / Report. Always row +
  // Compact pink-pill action row sitting right under the topRow —
  // mirrors student/businesses/[id]'s `actionRow`. Three rounded
  // pills (Request for Job, Leave a review, Report) that wrap to a
  // second line on a narrow phone instead of clipping.
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: '#FF0A6C',
  },
  actionPrimaryText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 12,
  },
  actionReport: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#DC2626',
  },
  actionReportText: {
    color: '#DC2626',
    fontWeight: '900',
    fontSize: 12,
  },
  // GOLD "remove request" pill — same shape as the Request-for-Job
  // pill but with a soft gold fill so it visually reads as the
  // alternate state of the same control. Sits next to the gold
  // banner above the action row for consistency.
  actionRemove: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: '#FFE9A8',
    borderWidth: 1.5,
    borderColor: '#E0B344',
  },
  actionRemoveText: {
    color: '#7A4A00',
    fontWeight: '900',
    fontSize: 12,
  },

  // Gold banner that anchors above the action row when one or more
  // pending JobRequests target this worker. Same warm gold family as
  // the remove button so the page reads as "you've already invited
  // this user" at a glance.
  requestedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFF6D9',
    borderColor: '#E0B344',
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  requestedBannerIconBox: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FFE9A8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  requestedBannerText: {
    flex: 1,
    color: '#7A4A00',
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 18,
  },
  requestedBannerStrong: {
    color: '#5A3700',
    fontWeight: '900',
  },

  // flex-wrap on both web and mobile so the buttons sit side-by-side
  // on a phone instead of stacking into one tall column. flexBasis 0
  // + flex 1 distributes width evenly across whatever subset renders
  // (Request + Report is the common pair; Review only shows if the
  // business has previously hired the worker).
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 18,
  },
  primaryButton: {
    flex: 1,
    flexBasis: 0,
    minWidth: 100,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 8,
    backgroundColor: '#FF0A6C',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 12.5,
    textAlign: 'center',
  },
  // Secondary "Leave a Review" — pink outline so it matches the rest of
  // the app instead of a grey block.
  secondaryButton: {
    flex: 1,
    flexBasis: 0,
    minWidth: 100,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#FF0A6C',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 12.5,
    textAlign: 'center',
  },
  // Report button — danger red outline (matches the Sign Out treatment
  // on the profile pages).
  reportButton: {
    flex: 1,
    flexBasis: 0,
    minWidth: 100,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#DC2626',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportText: {
    color: '#DC2626',
    fontWeight: '900',
    fontSize: 12.5,
    textAlign: 'center',
  },
  // SHARED modal styles — used by both the report popup AND the
  // request-job popup. No platform-specific minHeight here so the
  // request popup stays at its natural content size (the user
  // complained that they "got affected" — that was the previous
  // 92% minHeight forcing an oversized empty card). The report
  // popup applies its own inline size overrides where it's used.
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: isWeb ? 20 : 12,
  },
  modalCard: {
    width: '100%',
    maxWidth: 560,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    maxHeight: '88%',
    flexGrow: 0,
    flexShrink: 1,
    // overflow:hidden so the rounded corners are respected when the
    // inner ScrollView paints content right up to the edge.
    overflow: 'hidden',
  },
  // Mobile-only override applied to the REPORT popup specifically.
  // We give it a hard min-height so the pinned action footer sits
  // visibly inside the viewport — that's the only way to guarantee
  // Cancel + Submit are reachable without scrolling. Empty space
  // above is fine, the user explicitly asked for that trade-off.
  modalCardMobileTall: {
    minHeight: '88%',
    maxHeight: '94%',
  },
  // The inner ScrollView. flex:1 so it consumes whatever vertical
  // space the modalCard has after the action footer takes its share
  // — and the footer (rendered as a sibling) lands snug at the
  // bottom regardless of content length.
  modalScroll: {
    flex: 1,
  },
  // Generous bottom padding inside the scroll content so the last
  // row (Cancel + Submit / Send Request) is reliably reachable when
  // the user scrolls down — without this the action buttons sat
  // flush with the modal bottom and felt unreachable on a tall
  // popup. Extra padding adds an obvious "you can stop scrolling
  // here" buffer below the buttons.
  // Tighter top/bottom padding on mobile so the report popup's
  // reason list + textarea + two action buttons fit on a typical
  // phone viewport without the user having to scroll for the last
  // row. Web keeps its roomier padding.
  modalCardContent: {
    paddingHorizontal: isWeb ? 28 : 14,
    paddingTop: isWeb ? 28 : 12,
    paddingBottom: isWeb ? 28 : 12,
  },
  // Pink-accented header strip for the request / review / report
  // modals — icon tile + title + small subtitle, mirrors the pattern
  // used in profile section headers.
  // Tightened on mobile so the popup header doesn't eat space that
  // the action buttons below need. Same visual on web.
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: isWeb ? 16 : 8,
    paddingBottom: isWeb ? 14 : 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F1F6',
  },
  modalHeaderIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#100525',
    letterSpacing: 0.2,
  },
  modalSubtitleSmall: {
    color: '#6B7280',
    fontWeight: '700',
    fontSize: 12,
    marginTop: 2,
  },
  modalSubtitle: {
    color: '#6B7280',
    fontWeight: '700',
    fontSize: 13,
    marginBottom: 14,
    lineHeight: 18,
  },
  // ── Report-user modal styles ───────────────────────────────────────
  // Compressed copy + reason rows on mobile so the popup's six
  // reasons + description box + Cancel / Submit footer all fit on a
  // typical phone viewport without the user scrolling past the
  // buttons. Web keeps the roomier sizing.
  modalSub: {
    color: '#666',
    fontSize: isWeb ? 13 : 12,
    marginBottom: isWeb ? 10 : 6,
    lineHeight: isWeb ? 18 : 16,
  },
  modalLabel: {
    fontSize: isWeb ? 13 : 12,
    fontWeight: '800',
    color: '#100525',
    marginBottom: isWeb ? 6 : 4,
  },
  // Tightened on mobile so the six reason rows + description box +
  // two action buttons fit inside the modal without internal
  // scrolling on a typical phone viewport.
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: isWeb ? 10 : 8,
    paddingVertical: isWeb ? 6 : 4,
    paddingHorizontal: isWeb ? 10 : 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#ECECF2',
    marginBottom: isWeb ? 4 : 3,
  },
  reasonRowActive: {
    borderColor: '#FF0A6C',
    backgroundColor: '#FFF0F6',
  },
  reasonText: {
    fontSize: isWeb ? 14 : 13,
    color: '#100525',
  },
  radio: {
    width: isWeb ? 16 : 14,
    height: isWeb ? 16 : 14,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#9CA3AF',
  },
  radioActive: {
    borderColor: '#FF0A6C',
    backgroundColor: '#FF0A6C',
  },
  // Cancel + Submit row. Tighter top spacing on mobile so the
  // action footer always fits inside the popup without a scroll.
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: isWeb ? 12 : 8,
    paddingTop: isWeb ? 12 : 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F1F6',
  },
  modalCancel: {
    flex: 1,
    flexBasis: 0,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSubmit: {
    flex: 1,
    flexBasis: 0,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSubmitText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 13,
    textAlign: 'center',
  },

  /* ── Report submitted confirmation popup ──────────────────────── */
  reportDoneCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 22,
    alignItems: 'center',
    gap: 10,
  },
  reportDoneIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  reportDoneTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#100525',
    textAlign: 'center',
  },
  reportDoneSub: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 10,
  },
  reportDoneButton: {
    alignSelf: 'stretch',
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportDoneButtonText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 14,
  },
  modalJobList: { gap: 12, marginTop: 4 },
  // Friendly "no open jobs yet" block inside the Request for Job
  // modal — points the business owner straight to /jobs/post instead
  // of leaving them stuck at a dead-end empty list.
  emptyOpenJobs: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 6,
  },
  emptyOpenJobsTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#100525',
  },
  emptyOpenJobsButton: {
    marginTop: 4,
    paddingHorizontal: 18,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyOpenJobsButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
  },
  modalJobCard: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 16,
    padding: 14,
  },
  modalJobCardSelected: {
    borderColor: '#FF0A6C',
    backgroundColor: '#FFF0F6',
  },
  modalJobTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 6,
  },
  modalJobInfo: {
    color: '#666',
    fontWeight: '700',
    marginTop: 3,
  },
  // Cancel + Send row on both web and mobile. flexBasis 0 + flex 1
  // distributes width evenly. Slightly shorter than before so the
  // pair fits comfortably on a phone without overflowing.
  modalButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 22,
  },
  modalCancelButton: {
    flex: 1,
    flexBasis: 0,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 14,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 13,
    textAlign: 'center',
  },
  modalSendButton: {
    flex: 1,
    flexBasis: 0,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 14,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSendText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 13,
    textAlign: 'center',
  },
  // Top-right X close button — matches the X added to the admin
  // add-admin modal so dismiss UX is consistent across the app.
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  disabledButton: { opacity: 0.6 },
  starSelector: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    marginBottom: 16,
  },
  starButton: {
    fontSize: 32,
    color: '#D1D5DB',
    fontWeight: '900',
  },
  starButtonActive: {
    color: '#FF0A6C',
  },
  commentInput: {
    minHeight: 110,
    borderWidth: 1,
    borderColor: '#E2E2EA',
    borderRadius: 15,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 15,
    color: '#100525',
    backgroundColor: '#FAFAFD',
  },
});