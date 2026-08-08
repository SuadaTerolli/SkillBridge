/**
 * Business-side job detail page.
 *
 * Responsibilities:
 *   • Show the full job (title, description, requirements, skills,
 *     location, pay, timeline) in a clean, scannable layout.
 *   • Surface the applicants list with one-tap "Assign to this user"
 *     and "Reject" actions while the job is OPEN.
 *   • Once a worker is assigned, the job transitions to IN_PROGRESS,
 *     every other application + pending request is deleted server-
 *     side, and this screen shows an "Assigned worker" card + a
 *     "Mark as Completed" CTA.
 *   • After completion, both parties can leave reviews — we expose a
 *     pink "Review or report worker" pill that deep-links to the
 *     worker's profile (where the existing review modal lives).
 *
 * Robust loading: job + applications are fetched in parallel and
 * handled independently — if the applications endpoint errors we
 * still render the job page with an empty applicants list and a
 * small inline error, instead of blanking the entire screen with the
 * generic "Could not load job" modal.
 */
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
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
import { prettyAlert } from '@/components/PrettyAlert';
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;
const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

type Skill = {
  id: number;
  name: string;
};

type JobDetail = {
  id: string;
  title: string;
  location: string | null;
  jobCity?: string | null;
  jobCountry?: string | null;
  jobAddress?: string | null;
  isRemote: boolean;
  wageAmount: number | null;
  wageType: string | null;
  currency: string | null;
  deadline: string | null;
  startDate: string | null;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  description: string;
  requirements: string | null;
  estimatedHoursPerWeek: number | null;
  estimatedDurationDays: number | null;
  requiredSkills: Skill[];
  niceToHaveSkills: Skill[];
  assignedUserId: string | null;
  assignedUserType: string | null;
  assignedUserFirstName?: string | null;
  assignedUserLastName?: string | null;
  assignedUserAvatarUrl?: string | null;
  completedAt: string | null;
  applicantCount?: number | null;
};

type Application = {
  id: string;
  applicantId: string;
  applicantType: 'STUDENT' | 'OTHER_USER';
  applicantFirstName: string;
  applicantLastName: string;
  applicantAvatarUrl: string | null;
  applicantAverageStars: number | null;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  appliedAt: string;
  skills?: Skill[];
};

export default function BusinessJobDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();

  const [job, setJob] = useState<JobDetail | null>(null);
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [applicantsError, setApplicantsError] = useState<string | null>(null);
  // "Assign this user" flow — user taps an applicant card, taps the
  // Assign button at the end of the section, then the assign call
  // fires. Per spec: applications + requests are wiped, the job moves
  // to IN_PROGRESS and the Mark-as-Completed button appears.
  const [picked, setPicked] = useState<string | null>(null);

  // ── "Suggest a skill" state ─────────────────────────────────────
  // Businesses can suggest a new skill (not yet in the master list)
  // tied to *this* job. Once an admin approves, the skill is auto-
  // attached as a nice-to-have via job_skills. While it's still
  // pending we render a greyed-out "Pending approval" chip below
  // so the business can see it without re-submitting.
  type JobPendingSkill = { id: number; name: string; targetJobId: string | null };
  const [jobPendingSkills, setJobPendingSkills] = useState<JobPendingSkill[]>([]);
  const [suggestSkillName, setSuggestSkillName] = useState('');
  const [submittingSuggest, setSubmittingSuggest] = useState(false);

  // Ref to the applicants section so the "View applicants" pill at the
  // top can smooth-scroll the page down to it on tap.
  const scrollRef = useRef<ScrollView>(null);
  const applicantsY = useRef(0);

  useFocusEffect(
    useCallback(() => {
      if (id) loadJobData();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]),
  );

  // The single accepted applicant (only exists when status is
  // IN_PROGRESS or COMPLETED — we delete every other application as
  // part of the accept flow, so this is at most one row).
  const acceptedApplication = useMemo(
    () => applications.find((app) => app.status === 'ACCEPTED'),
    [applications],
  );

  const assignedDisplayName = useMemo(() => {
    if (job?.assignedUserFirstName || job?.assignedUserLastName) {
      return `${job.assignedUserFirstName ?? ''} ${job.assignedUserLastName ?? ''}`.trim();
    }
    if (acceptedApplication) {
      return `${acceptedApplication.applicantFirstName} ${acceptedApplication.applicantLastName}`.trim();
    }
    return 'Assigned worker';
  }, [job, acceptedApplication]);

  // ────────── data loading ──────────

  const loadJobData = async () => {
    // We fetch job + applications in parallel. The job request HAS to
    // succeed for the page to be meaningful; the applications request
    // is best-effort — if it errors we still show the job and surface
    // an inline retry hint.
    setLoading(true);
    setApplicantsError(null);

    try {
      const token = await getAccessToken();
      const headers: Record<string, string> = token
        ? { Authorization: `Bearer ${token}` }
        : {};

      // 1) Job detail — required. Cache-bust the URL so the browser
      //    can't serve a stale 403 from an earlier anonymous attempt.
      const jobResponse = await fetch(
        `${API_URL}/api/jobs/${id}?_=${Date.now()}`,
        { headers, cache: 'no-store' as any },
      );
      if (!jobResponse.ok) {
        const body = await safeBody(jobResponse);
        console.log(
          `[job-detail] /api/jobs/${id} returned HTTP ${jobResponse.status}:`,
          body,
        );
        throw new Error(
          friendlyJobError(jobResponse.status, body) ||
            `Failed to fetch job (HTTP ${jobResponse.status})${
              body ? ` — ${body}` : ''
            }.`,
        );
      }
      const jobData: JobDetail = await jobResponse.json();
      setJob(jobData);

      // 1b) Pending skill suggestions tied to *this* job. Best-effort,
      //     same as applications below. The endpoint returns this
      //     user's still-pending submissions; we keep only the ones
      //     whose targetJobId matches the current job.
      try {
        const pendingRes = await fetch(`${API_URL}/api/skills/my/pending`, {
          headers,
        });
        if (pendingRes.ok) {
          const rows = await pendingRes.json();
          const filtered = (Array.isArray(rows) ? rows : [])
            .filter((r: any) => r.targetJobId === id)
            .map((r: any) => ({
              id: r.id,
              name: r.name,
              targetJobId: r.targetJobId,
            }));
          setJobPendingSkills(filtered);
        } else {
          setJobPendingSkills([]);
        }
      } catch {
        setJobPendingSkills([]);
      }

      // 2) Applications — best-effort. If this fails we still render
      // the page; the user can tap the inline retry.
      try {
        const appsResponse = await fetch(
          `${API_URL}/api/jobs/${id}/applications`,
          { headers },
        );
        if (!appsResponse.ok) {
          throw new Error(`Applications HTTP ${appsResponse.status}`);
        }
        const appsData: Application[] = await appsResponse.json();
        // Enrich each application with the applicant's public skills
        // for the "matching skills" badge — but cap concurrency at 4
        // so we don't fan out 20 parallel fetches on a popular job.
        const enriched = await mapWithLimit(appsData, 4, async (app) => {
          try {
            const typePath =
              app.applicantType === 'STUDENT' ? 'students' : 'other-users';
            const profileResponse = await fetch(
              `${API_URL}/api/${typePath}/${app.applicantId}/public`,
              { headers },
            );
            if (!profileResponse.ok) return app;
            const profileData = await profileResponse.json();
            return { ...app, skills: profileData.skills || [] };
          } catch {
            return app;
          }
        });
        setApplications(enriched);
      } catch (appsErr) {
        console.log('Applications fetch failed:', appsErr);
        setApplications([]);
        setApplicantsError(
          "We couldn't load the applicants list right now. Try again in a moment.",
        );
      }
    } catch (error: any) {
      console.log('Job detail load failed:', error);
      const msg =
        (error && error.message) ||
        "We couldn't fetch this job's details. Try again in a moment.";
      prettyAlert({
        title: 'Could not load job',
        message: msg,
        kind: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  // ────────── actions ──────────

  // Suggest a new skill for THIS job. Hits /api/skills/submit with
  // targetJobId set to the current job — on admin approve, the
  // backend automatically attaches the new skill to job_skills with
  // is_required = false (nice-to-have). While pending it shows up
  // below the existing skills as a greyed-out "Pending approval"
  // chip so the business doesn't re-submit by mistake.
  const submitSkillSuggestion = async () => {
    const value = suggestSkillName.trim();
    if (!value || !id) return;
    try {
      setSubmittingSuggest(true);
      const token = await getAccessToken();
      if (!token) {
        prettyAlert({
          title: 'Sign in required',
          message: 'Please sign in again and retry.',
          kind: 'warning',
        });
        return;
      }
      const res = await fetch(`${API_URL}/api/skills/submit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ skillName: value, targetJobId: id }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let detail = text;
        try {
          detail = JSON.parse(text).message || text;
        } catch {
          /* ignore */
        }
        const isDuplicate =
          res.status === 409 || /already/i.test(detail || '');
        prettyAlert({
          title: isDuplicate ? 'Skill already exists' : 'Could not submit skill',
          message:
            detail || 'It may already exist or be pending approval.',
          kind: isDuplicate ? 'warning' : 'error',
        });
        return;
      }
      const row = await res.json().catch(() => null);
      if (row && typeof row.id === 'number') {
        setJobPendingSkills((prev) => [
          ...prev.filter((p) => p.id !== row.id),
          { id: row.id, name: row.name, targetJobId: row.targetJobId ?? id },
        ]);
      }
      setSuggestSkillName('');
      prettyAlert({
        title: 'Skill submitted',
        message:
          "We've sent it to an admin for approval. Once approved we'll attach it to this job as a nice-to-have automatically.",
        kind: 'success',
      });
    } catch (err: any) {
      prettyAlert({
        title: 'Could not submit',
        message: err?.message ?? 'Try again.',
        kind: 'error',
      });
    } finally {
      setSubmittingSuggest(false);
    }
  };

  // Promote one applicant to ACCEPTED + transition the job to
  // IN_PROGRESS. The backend deletes every OTHER pending application
  // and every pending JobRequest as part of the same transaction.
  const assignToUser = async (app: Application) => {
    const fullName = `${app.applicantFirstName} ${app.applicantLastName}`.trim();
    const confirmed = await prettyAlert({
      title: `Assign this job to ${fullName}?`,
      message:
        'They’ll be marked as the assigned worker and the job will move to "In progress". '
        + 'All other applications and pending requests for this job will be removed.',
      kind: 'warning',
      confirm: true,
      okText: 'Assign worker',
      cancelText: 'Cancel',
    });
    if (!confirmed) return;

    try {
      setActionLoading(true);
      const token = await getAccessToken();
      const response = await fetch(
        `${API_URL}/api/jobs/${id}/applications/${app.id}/accept`,
        {
          method: 'PUT',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        },
      );
      if (!response.ok) {
        const body = await safeBody(response);
        throw new Error(body || `Failed (HTTP ${response.status})`);
      }
      await prettyAlert({
        title: 'Worker assigned',
        message:
          `${fullName} is now on the job. You'll be able to mark it as completed once the work is done.`,
        kind: 'success',
      });
      loadJobData();
    } catch (error: any) {
      console.log('assignToUser error', error);
      prettyAlert({
        title: 'Could not assign worker',
        message:
          (error && error.message) ||
          "Something went wrong while assigning the worker. Please try again.",
        kind: 'error',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const rejectApplicant = async (app: Application) => {
    const confirmed = await prettyAlert({
      title: 'Reject this applicant?',
      message: 'They will be notified that their application was not selected.',
      kind: 'warning',
      confirm: true,
      okText: 'Reject applicant',
      cancelText: 'Keep pending',
    });
    if (!confirmed) return;
    try {
      setActionLoading(true);
      const token = await getAccessToken();
      const response = await fetch(
        `${API_URL}/api/jobs/${id}/applications/${app.id}/reject`,
        {
          method: 'PUT',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        },
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      await prettyAlert({
        title: 'Applicant rejected',
        message: "They've been notified.",
        kind: 'info',
      });
      loadJobData();
    } catch (error) {
      console.log(error);
      prettyAlert({
        title: 'Could not reject',
        message: "We couldn't reject this applicant right now. Please try again.",
        kind: 'error',
      });
    } finally {
      setActionLoading(false);
    }
  };

  // DELETE /api/jobs/{id} — wipes the listing from the business's
  // account permanently. Allowed for OPEN AND CANCELLED jobs (backend
  // now sweeps job_skills / job_applications / job_requests and
  // null-outs any pending_skills.target_job_id pointing at this job
  // before the delete itself runs). IN_PROGRESS / COMPLETED stay
  // protected — those carry assigned worker + reviews and can't be
  // erased without dropping the platform's history. The visibility
  // condition below mirrors that: button is rendered only when the
  // job is OPEN or CANCELLED.
  const deleteJob = async () => {
    if (!job) return;
    const confirmed = await prettyAlert({
      title: 'Delete this job?',
      message:
        'The listing will be permanently removed. You can\'t undo this.',
      kind: 'warning',
      confirm: true,
      okText: 'Delete',
      cancelText: 'Keep',
    });
    if (!confirmed) return;
    try {
      setActionLoading(true);
      const token = await getAccessToken();
      const res = await fetch(`${API_URL}/api/jobs/${id}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok && res.status !== 204) {
        const body = await safeBody(res);
        throw new Error(body || `HTTP ${res.status}`);
      }
      await prettyAlert({
        title: 'Job deleted',
        message: 'The listing has been removed.',
        kind: 'success',
      });
      router.back();
    } catch (error: any) {
      prettyAlert({
        title: "Couldn't delete job",
        message:
          (error && error.message) ||
          'Please try again in a moment.',
        kind: 'error',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const cancelJob = async () => {
    const confirmed = await prettyAlert({
      title: 'Cancel this job?',
      message:
        'The listing will be closed and no new applications can come in. '
        + 'Every pending application and request for this job will be removed. '
        + "This can't be undone.",
      kind: 'warning',
      confirm: true,
      okText: 'Cancel job',
      cancelText: 'Keep listing',
    });
    if (!confirmed) return;
    try {
      setActionLoading(true);
      const token = await getAccessToken();
      const response = await fetch(`${API_URL}/api/jobs/${id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status: 'cancelled' }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      await prettyAlert({
        title: 'Job cancelled',
        message: 'The listing is closed.',
        kind: 'info',
      });
      loadJobData();
    } catch (error) {
      console.log(error);
      prettyAlert({
        title: 'Could not cancel',
        message: "We couldn't cancel this job right now. Please try again.",
        kind: 'error',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const markAsCompleted = async () => {
    // The backend now reuses the already-stamped assignedUserId on the
    // job entity when the body doesn't carry one, so we can complete
    // without re-deriving the assigned worker on the client. We still
    // send the body for older deploys that haven't picked up the fix.
    if (!job) return;
    const assignedId = job.assignedUserId || acceptedApplication?.applicantId;
    const assignedTypeUpper =
      job.assignedUserType?.toUpperCase() ||
      acceptedApplication?.applicantType ||
      null;

    if (!assignedId || !assignedTypeUpper) {
      prettyAlert({
        title: 'No assigned worker',
        message:
          'You need to assign an applicant before marking the job as completed.',
        kind: 'warning',
      });
      return;
    }

    const confirmed = await prettyAlert({
      title: 'Mark this job as completed?',
      message:
        'Both you and the worker will then be able to review each other. '
        + "You won't be able to undo this.",
      kind: 'info',
      confirm: true,
      okText: 'Mark as completed',
      cancelText: 'Not yet',
    });
    if (!confirmed) return;

    try {
      setActionLoading(true);
      const token = await getAccessToken();
      const response = await fetch(`${API_URL}/api/jobs/${id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          status: 'completed',
          assignedUserId: assignedId,
          assignedUserType: assignedTypeUpper.toLowerCase(),
        }),
      });
      if (!response.ok) {
        const body = await safeBody(response);
        throw new Error(body || `HTTP ${response.status}`);
      }
      await prettyAlert({
        title: 'Job completed!',
        message:
          'You can now leave a review for the worker from their profile, and they can review you too.',
        kind: 'success',
      });
      loadJobData();
    } catch (error: any) {
      console.log(error);
      prettyAlert({
        title: 'Could not complete',
        message:
          (error && error.message) ||
          "We couldn't mark this job as completed. Please try again.",
        kind: 'error',
      });
    } finally {
      setActionLoading(false);
    }
  };

  // ────────── render helpers ──────────

  const getMatchingSkills = (app: Application): Skill[] => {
    if (!job || !app.skills) return [];
    const jobSkillIds = new Set(
      [...job.requiredSkills, ...job.niceToHaveSkills].map((s) => s.id),
    );
    return app.skills.filter((s) => jobSkillIds.has(s.id));
  };

  const scrollToApplicants = () => {
    if (scrollRef.current && applicantsY.current > 0) {
      scrollRef.current.scrollTo({ y: applicantsY.current - 12, animated: true });
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={PINK} />
      </View>
    );
  }

  if (!job) {
    return (
      <ScrollView style={styles.page} contentContainerStyle={styles.content}>
        <View style={styles.errorCard}>
          <View style={styles.errorIconBox}>
            <Ionicons name="alert-circle-outline" size={28} color="#D80000" />
          </View>
          <Text style={styles.errorTitle}>Couldn't load this job</Text>
          <Text style={styles.errorText}>
            The job may have been removed, or there was a problem reaching the
            server. Try going back and reopening it.
          </Text>
          <Pressable style={styles.retryButton} onPress={loadJobData}>
            <Ionicons name="reload" size={14} color="#FFFFFF" />
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => router.back()}>
            <Ionicons name="chevron-back" size={14} color={PINK} />
            <Text style={styles.secondaryText}>Back to my jobs</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  const pendingApps = applications.filter((a) => a.status === 'PENDING');
  const showAssignedCard =
    job.status === 'IN_PROGRESS' || job.status === 'COMPLETED';
  const showApplicantsSection = job.status === 'OPEN';

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.page}
      contentContainerStyle={styles.content}
    >
      <View style={styles.shell}>
        {/* TOP BAR — back chip + role chip */}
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
          <View style={styles.chipPill}>
            <Ionicons name="briefcase-outline" size={12} color={PINK} />
            <Text style={styles.chipText}>Job detail</Text>
          </View>
        </View>

        {/* HOW-IT-WORKS hint — shown only while the job is OPEN so the
            user understands the two paths into assignment. Once a
            worker is assigned the page already has its own "Assigned
            to <name>" card; the hint would be redundant noise then. */}
        {job.status === 'OPEN' ? (
          <View style={styles.howItWorksCard}>
            <Ionicons
              name="information-circle-outline"
              size={14}
              color={PINK}
            />
            <Text style={styles.howItWorksText}>
              A job is assigned in two ways: you tap an{' '}
              <Text style={styles.howItWorksStrong}>applicant</Text> below and
              hit{' '}
              <Text style={styles.howItWorksStrong}>Assign this user</Text>,{' '}
              <Text style={styles.howItWorksStrong}>or</Text> you sent a{' '}
              <Text style={styles.howItWorksStrong}>request</Text> from a
              worker's profile and they accept it. Either way, every other
              application + request on this job is wiped and the listing
              moves to In progress.
            </Text>
          </View>
        ) : null}

        {/* HEADER CARD — title + status + quick-action row */}
        <View style={styles.headerCard}>
          <View style={styles.titleBlock}>
            <Text style={styles.title}>{job.title}</Text>
            <View style={styles.headerMetaRow}>
              <StatusBadge status={job.status} />
              <View style={styles.dotPill}>
                <Ionicons name="location-outline" size={11} color="#6B7280" />
                <Text style={styles.dotPillText}>
                  {job.isRemote
                    ? 'Remote'
                    : (job.location || 'Location not specified')}
                </Text>
              </View>
              {(job.wageAmount !== null && job.wageAmount !== undefined) ? (
                <View style={styles.dotPill}>
                  <Ionicons name="cash-outline" size={11} color="#6B7280" />
                  <Text style={styles.dotPillText}>
                    {job.wageAmount} {job.currency || 'EUR'}
                    {job.wageType ? ` / ${formatText(job.wageType)}` : ''}
                  </Text>
                </View>
              ) : null}
              <View style={styles.dotPill}>
                <Ionicons name="people-outline" size={11} color="#6B7280" />
                <Text style={styles.dotPillText}>
                  {applications.length} applicant
                  {applications.length === 1 ? '' : 's'}
                </Text>
              </View>
            </View>
          </View>

          {/* Quick action row — only visible while the listing is open. */}
          {showApplicantsSection ? (
            <View style={styles.quickActions}>
              <Pressable
                style={({ pressed }) => [
                  styles.quickButton,
                  pressed && { opacity: 0.88 },
                ]}
                onPress={scrollToApplicants}
              >
                <Ionicons name="people" size={14} color="#FFFFFF" />
                <Text style={styles.quickButtonText}>
                  View applicants ({pendingApps.length})
                </Text>
              </Pressable>

              <Pressable
                style={({ pressed }) => [
                  styles.quickGhost,
                  pressed && { opacity: 0.88 },
                ]}
                onPress={cancelJob}
                disabled={actionLoading}
              >
                <Ionicons name="close-circle-outline" size={14} color="#D80000" />
                <Text style={styles.quickGhostText}>Cancel job</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {/* ASSIGNED WORKER CARD — visible while the job is in progress or
            already completed. The IN_PROGRESS state gets a GOLD wash
            so the page reads "this is yours to finish" at a glance,
            per user spec. COMPLETED stays blue-neutral because it's
            done. */}
        {showAssignedCard ? (
          <View
            style={[
              styles.assignedCard,
              job.status === 'IN_PROGRESS' && styles.assignedCardGold,
            ]}
          >
            <View style={styles.assignedHeaderRow}>
              <View
                style={[
                  styles.assignedIconBox,
                  job.status === 'IN_PROGRESS' && styles.assignedIconBoxGold,
                ]}
              >
                <Ionicons
                  name={job.status === 'COMPLETED' ? 'checkmark-done' : 'sparkles'}
                  size={16}
                  color={job.status === 'IN_PROGRESS' ? '#7A4A00' : PINK}
                />
              </View>
              <Text
                style={[
                  styles.assignedHeaderText,
                  job.status === 'IN_PROGRESS' && { color: '#7A4A00' },
                ]}
              >
                {job.status === 'COMPLETED'
                  ? `Completed by ${assignedDisplayName}`
                  : `Assigned to ${assignedDisplayName}`}
              </Text>
            </View>

            <View style={styles.assignedBody}>
              {job.assignedUserAvatarUrl ? (
                <Image
                  source={{ uri: job.assignedUserAvatarUrl }}
                  style={styles.avatarLg}
                />
              ) : (
                <View style={styles.avatarLgPlaceholder}>
                  <Text style={styles.avatarLgText}>
                    {initials(assignedDisplayName)}
                  </Text>
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.assignedName}>{assignedDisplayName}</Text>
                {job.status === 'COMPLETED' ? (
                  <Text style={styles.assignedSub}>
                    Completed on {formatDateTime(job.completedAt)}
                  </Text>
                ) : (
                  <Text style={styles.assignedSub}>
                    The job is currently in progress.
                  </Text>
                )}
              </View>
            </View>

            <View style={styles.assignedActions}>
              {(job.assignedUserId && job.assignedUserType) ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.assignedGhost,
                    pressed && { opacity: 0.9 },
                  ]}
                  onPress={() =>
                    router.push({
                      pathname: '/business/search/[id]',
                      params: {
                        id: job.assignedUserId!,
                        type: (job.assignedUserType || 'STUDENT').toLowerCase(),
                      },
                    } as any)
                  }
                >
                  <Ionicons name="person-outline" size={14} color={PINK} />
                  <Text style={styles.assignedGhostText}>
                    {job.status === 'COMPLETED'
                      ? 'Review or report worker'
                      : 'View worker profile'}
                  </Text>
                </Pressable>
              ) : null}
              {job.status === 'IN_PROGRESS' ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.assignedPrimary,
                    pressed && { opacity: 0.9 },
                  ]}
                  onPress={markAsCompleted}
                  disabled={actionLoading}
                >
                  <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                  <Text style={styles.assignedPrimaryText}>
                    Mark as completed
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* INFO GRID — wage, hours, duration, dates */}
        <View style={styles.section}>
          <SectionHeader icon="document-text-outline" title="Overview" />
          <View style={styles.infoGrid}>
            <InfoItem
              label="Wage"
              value={
                job.wageAmount !== null && job.wageAmount !== undefined
                  ? `${job.wageAmount} ${job.currency || 'EUR'}${job.wageType ? ` / ${formatText(job.wageType)}` : ''}`
                  : 'Unpaid / volunteer'
              }
            />
            <InfoItem
              label="Hours / week"
              value={
                job.estimatedHoursPerWeek !== null && job.estimatedHoursPerWeek !== undefined
                  ? String(job.estimatedHoursPerWeek)
                  : 'Not specified'
              }
            />
            <InfoItem
              label="Duration"
              value={
                job.estimatedDurationDays
                  ? `${job.estimatedDurationDays} days`
                  : 'Not specified'
              }
            />
            <InfoItem label="Start date" value={formatDate(job.startDate)} />
            <InfoItem label="Deadline" value={formatDate(job.deadline)} />
            <InfoItem
              label="Work mode"
              value={job.isRemote ? 'Remote' : 'On-site'}
            />
          </View>
        </View>

        {/* DESCRIPTION */}
        <View style={styles.section}>
          <SectionHeader icon="reader-outline" title="Description" />
          <Text style={styles.sectionText}>{job.description}</Text>
        </View>

        {/* REQUIREMENTS — only if present */}
        {job.requirements ? (
          <View style={styles.section}>
            <SectionHeader icon="checkmark-circle-outline" title="Requirements" />
            <Text style={styles.sectionText}>{job.requirements}</Text>
          </View>
        ) : null}

        {/* SKILLS */}
        <View style={styles.section}>
          <SectionHeader icon="ribbon-outline" title="Skills" />
          <SkillRow label="Required" skills={job.requiredSkills} required />
          <SkillRow label="Nice to have" skills={job.niceToHaveSkills} />

          {/* Pending suggestions for THIS job — greyed out so the
              business sees they're queued for admin approval and
              don't re-submit. After approval the backend auto-
              attaches the row to job_skills as nice-to-have and the
              chip moves up into the row above on the next refresh. */}
          {jobPendingSkills.length > 0 ? (
            <View style={styles.pendingSkillRow}>
              <Text style={styles.pendingSkillLabel}>Pending approval</Text>
              <View style={styles.pendingSkillsWrap}>
                {jobPendingSkills.map((p) => (
                  <View key={`pending-${p.id}`} style={styles.pendingSkillTag}>
                    <Ionicons name="time-outline" size={12} color="#7C5800" />
                    <Text style={styles.pendingSkillText}>{p.name}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* "Suggest a skill" — only the owning business sees this
              form (the page is already business-only). The submission
              passes targetJobId so the approved skill auto-attaches
              to *this* job as nice-to-have. */}
          <View style={styles.suggestSkillBox}>
            <Text style={styles.suggestSkillLabel}>Can't find a skill?</Text>
            <Text style={styles.suggestSkillHint}>
              Type a name below and submit for admin approval. Once
              approved we'll add it to this job automatically as a
              nice-to-have.
            </Text>
            <View style={styles.suggestSkillRow}>
              <TextInput
                style={styles.suggestSkillInput}
                placeholder="e.g. React Native, Solidworks…"
                placeholderTextColor="#9CA3AF"
                value={suggestSkillName}
                onChangeText={setSuggestSkillName}
              />
              <Pressable
                style={[
                  styles.suggestSkillButton,
                  (submittingSuggest || !suggestSkillName.trim()) && {
                    opacity: 0.5,
                  },
                ]}
                onPress={submitSkillSuggestion}
                disabled={submittingSuggest || !suggestSkillName.trim()}
              >
                <Ionicons name="add" size={14} color="#FFFFFF" />
                <Text style={styles.suggestSkillButtonText}>
                  {submittingSuggest ? 'Sending…' : 'Submit for approval'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>

        {/* APPLICANTS — only when the job is OPEN. Once it's been
            filled the worker lives in the assigned-card above. */}
        {showApplicantsSection ? (
          <View
            style={styles.section}
            onLayout={(e) => {
              applicantsY.current = e.nativeEvent.layout.y;
            }}
          >
            <SectionHeader
              icon="people-outline"
              title={`Applicants (${pendingApps.length})`}
            />

            {/* The applicants-error banner used to live here, but the
                user found it noisy. The endpoint is robust now anyway —
                a transient failure just leaves the list empty, and a
                tap on the screen refreshes via useFocusEffect. */}

            {pendingApps.length === 0 ? (
              <View style={styles.emptyApplicants}>
                <Ionicons name="people-outline" size={28} color={PINK} />
                <Text style={styles.emptyApplicantsTitle}>No applicants yet</Text>
                <Text style={styles.emptyApplicantsText}>
                  Once people apply, you'll see them here with their matching
                  skills and a one-tap Assign button.
                </Text>
              </View>
            ) : (
              <>
                {/* Helper text per user spec — "click an applicant to
                    assign to it and click assign button at end". */}
                <Text style={styles.applicantPickHint}>
                  Tap an applicant to select them, then tap{' '}
                  <Text style={styles.applicantPickHintStrong}>
                    Assign this user
                  </Text>{' '}
                  at the end of the section to give them the job.
                </Text>
                <View style={styles.applicantList}>
                  {pendingApps.map((app) => {
                    const matchingSkills = getMatchingSkills(app);
                    const isPicked = picked === app.id;
                    return (
                      <Pressable
                        key={app.id}
                        onPress={() => setPicked(isPicked ? null : app.id)}
                        style={({ pressed }) => [
                          styles.applicantCard,
                          isPicked && styles.applicantCardPicked,
                          pressed && { opacity: 0.95 },
                        ]}
                      >
                        <View style={styles.applicantTop}>
                          {app.applicantAvatarUrl ? (
                            <Image
                              source={{ uri: app.applicantAvatarUrl }}
                              style={styles.avatar}
                            />
                          ) : (
                            <View style={styles.avatarPlaceholder}>
                              <Text style={styles.avatarText}>
                                {(app.applicantFirstName?.[0] ?? '?')}
                                {(app.applicantLastName?.[0] ?? '')}
                              </Text>
                            </View>
                          )}

                          <View style={styles.applicantInfo}>
                            <Text style={styles.applicantName}>
                              {app.applicantFirstName} {app.applicantLastName}
                            </Text>
                            <View style={styles.applicantMetaRow}>
                              <View style={styles.miniPill}>
                                <Ionicons name="star" size={10} color="#F59E0B" />
                                <Text style={styles.miniPillText}>
                                  {app.applicantAverageStars
                                    ? Number(app.applicantAverageStars).toFixed(1)
                                    : 'No rating'}
                                </Text>
                              </View>
                              <View style={styles.miniPill}>
                                <Ionicons
                                  name="time-outline"
                                  size={10}
                                  color="#6B7280"
                                />
                                <Text style={styles.miniPillText}>
                                  Applied {formatDateTime(app.appliedAt)}
                                </Text>
                              </View>
                            </View>
                          </View>

                          {/* Selection chip — solid pink when the
                              applicant is the one the user has tapped. */}
                          {isPicked ? (
                            <View style={styles.pickedChip}>
                              <Ionicons name="checkmark" size={11} color="#FFFFFF" />
                              <Text style={styles.pickedChipText}>Selected</Text>
                            </View>
                          ) : null}
                        </View>

                        {matchingSkills.length > 0 ? (
                          <View style={styles.matchWrap}>
                            {matchingSkills.map((skill) => (
                              <View key={skill.id} style={styles.matchTag}>
                                <Ionicons
                                  name="checkmark"
                                  size={10}
                                  color={PINK}
                                />
                                <Text style={styles.matchTagText}>
                                  {skill.name}
                                </Text>
                              </View>
                            ))}
                          </View>
                        ) : (
                          <Text style={styles.noMatchText}>
                            No matching skills shown
                          </Text>
                        )}

                        {/* Per-applicant Reject + View profile pills.
                            Assign is intentionally a SECTION-level
                            button below — the user selects an applicant
                            first, then clicks one Assign for the
                            whole section. */}
                        <View style={styles.applicantActions}>
                          <Pressable
                            style={({ pressed }) => [
                              styles.rejectBtn,
                              pressed && { opacity: 0.9 },
                              actionLoading && styles.btnDisabled,
                            ]}
                            onPress={() => rejectApplicant(app)}
                            disabled={actionLoading}
                          >
                            <Ionicons name="close" size={14} color="#D80000" />
                            <Text style={styles.rejectBtnText}>Reject</Text>
                          </Pressable>

                          <Pressable
                            style={({ pressed }) => [
                              styles.viewProfileBtn,
                              pressed && { opacity: 0.9 },
                            ]}
                            onPress={() =>
                              router.push({
                                pathname: '/business/search/[id]',
                                params: {
                                  id: app.applicantId,
                                  type: (app.applicantType || 'STUDENT').toLowerCase(),
                                },
                              } as any)
                            }
                          >
                            <Ionicons name="open-outline" size={13} color={PINK} />
                            <Text style={styles.viewProfileBtnText}>
                              View profile
                            </Text>
                          </Pressable>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

                {/* Big section-level Assign control at the very end
                    of the Applicants section. Disabled until the user
                    picks an applicant. Tap → confirm → backend wipes
                    other apps/requests → status becomes IN_PROGRESS. */}
                <Pressable
                  style={({ pressed }) => [
                    styles.assignBigBtn,
                    pressed && { opacity: 0.9 },
                    (!picked || actionLoading) && styles.btnDisabled,
                  ]}
                  onPress={() => {
                    const app = pendingApps.find((a) => a.id === picked);
                    if (app) assignToUser(app);
                  }}
                  disabled={!picked || actionLoading}
                >
                  {actionLoading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="person-add" size={16} color="#FFFFFF" />
                      <Text style={styles.assignBigBtnText}>
                        {picked
                          ? 'Assign this user'
                          : 'Pick an applicant to assign'}
                      </Text>
                    </>
                  )}
                </Pressable>
              </>
            )}
          </View>
        ) : null}

        {/* CANCELLED footer card — explanatory message in place of the
            assigned/applicants cards so the page still reads well. */}
        {job.status === 'CANCELLED' ? (
          <View style={styles.cancelledCard}>
            <Ionicons name="close-circle" size={20} color="#D80000" />
            <Text style={styles.cancelledText}>
              This job was cancelled.{' '}
              {job.completedAt ? `On ${formatDateTime(job.completedAt)}.` : ''}
            </Text>
          </View>
        ) : null}

        {/* Bottom danger zone — Delete is suppressed once a job is
            actually being worked on (IN_PROGRESS) or has been
            completed, per the user's spec. Removing a job at those
            stages would orphan the assigned student's work history
            and the business's own record of what was done. Cancel
            (above, only visible while IN_PROGRESS) is the right
            action there. OPEN / CANCELLED jobs still expose Delete. */}
        {job.status !== 'IN_PROGRESS' && job.status !== 'COMPLETED' ? (
          <View style={styles.dangerCard}>
            <View style={styles.dangerCardHeader}>
              <Ionicons name="warning-outline" size={14} color="#D80000" />
              <Text style={styles.dangerCardTitle}>Danger zone</Text>
            </View>
            <Text style={styles.dangerCardText}>
              Removes the listing from your account permanently. Use Cancel
              (above) instead if you want to keep it on record.
            </Text>
            <Pressable
              style={({ pressed }) => [
                styles.deleteJobBtn,
                pressed && { opacity: 0.9 },
                actionLoading && styles.btnDisabled,
              ]}
              onPress={deleteJob}
              disabled={actionLoading}
            >
              <Ionicons name="trash-outline" size={14} color="#FFFFFF" />
              <Text style={styles.deleteJobBtnText}>Delete job</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

// ────────────────────────────── helpers ──────────────────────────────

function StatusBadge({ status }: { status: string }) {
  return (
    <View style={[styles.statusBadge, getStatusStyle(status)]}>
      <Text style={styles.statusText}>{formatText(status)}</Text>
    </View>
  );
}

function SectionHeader({
  icon,
  title,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionIconBox}>
        <Ionicons name={icon} size={14} color={PINK} />
      </View>
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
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

function SkillRow({
  label,
  skills,
  required,
}: {
  label: string;
  skills: Skill[];
  required?: boolean;
}) {
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={styles.skillRowLabel}>{label}</Text>
      {skills.length === 0 ? (
        <Text style={styles.skillRowEmpty}>None</Text>
      ) : (
        <View style={styles.skillsWrap}>
          {skills.map((skill) => (
            <View
              key={skill.id}
              style={[
                styles.skillTag,
                required ? styles.skillTagReq : styles.skillTagNice,
              ]}
            >
              <Text
                style={[
                  styles.skillTagText,
                  required ? styles.skillTagTextReq : styles.skillTagTextNice,
                ]}
              >
                {skill.name}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function formatText(text: string) {
  return text
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatDate(date: string | null) {
  if (!date) return 'Not specified';
  const parsedDate = new Date(date);
  if (Number.isNaN(parsedDate.getTime())) return date;
  return parsedDate.toLocaleDateString();
}

function formatDateTime(date: string | null | undefined) {
  if (!date) return 'Not specified';
  const parsedDate = new Date(date);
  if (Number.isNaN(parsedDate.getTime())) return date;
  return parsedDate.toLocaleDateString();
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function getStatusStyle(status: string) {
  switch (status) {
    case 'OPEN':
    case 'PENDING':
      return styles.openBadge;
    case 'IN_PROGRESS':
    case 'ACCEPTED':
      return styles.progressBadge;
    case 'COMPLETED':
      return styles.completedBadge;
    case 'CANCELLED':
    case 'REJECTED':
      return styles.cancelledBadge;
    default:
      return styles.openBadge;
  }
}

async function safeBody(res: Response): Promise<string> {
  try {
    const text = await res.text();
    try {
      const parsed = JSON.parse(text);
      return parsed.message || parsed.error || parsed.detail || text;
    } catch {
      return text;
    }
  } catch {
    return '';
  }
}

function friendlyJobError(status: number, body: string): string | null {
  if (status === 404) {
    return "This job doesn't exist or has been removed.";
  }
  if (status === 403) {
    return body || "You don't have access to this job.";
  }
  if (status === 401) {
    return 'Your session has expired. Please sign in again.';
  }
  return null;
}

/** Map an array of inputs to outputs with bounded concurrency. */
async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const workers = new Array(Math.min(limit, items.length))
    .fill(0)
    .map(async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        out[idx] = await fn(items[idx]);
      }
    });
  await Promise.all(workers);
  return out;
}

// ────────────────────────────── styles ──────────────────────────────

const styles = StyleSheet.create({
  // ── Pending-skill / suggest-skill block on job detail ─────────
  pendingSkillRow: {
    marginTop: 8,
    marginBottom: 4,
  },
  pendingSkillLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#7C5800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  pendingSkillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pendingSkillTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFF3CD',
    borderColor: '#F1D58B',
    borderWidth: 1,
  },
  pendingSkillText: {
    color: '#7C5800',
    fontSize: 12,
    fontWeight: '600',
  },
  suggestSkillBox: {
    marginTop: 14,
    padding: 12,
    backgroundColor: '#FFF7FB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  suggestSkillLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FF0A6C',
    marginBottom: 4,
  },
  suggestSkillHint: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 8,
  },
  suggestSkillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  suggestSkillInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#FFD8E7',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
    color: '#111827',
    fontSize: 13,
  },
  suggestSkillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#FF0A6C',
    borderRadius: 10,
  },
  suggestSkillButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  page: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  content: {
    padding: isWeb ? 28 : 14,
    paddingBottom: 80,
    alignItems: 'center',
  },
  shell: {
    width: '100%',
    maxWidth: 1000,
    gap: 14,
  },
  center: {
    flex: 1,
    backgroundColor: '#FFF7FB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ── Error state ──
  errorCard: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 22,
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    shadowColor: PINK,
    shadowOpacity: 0.07,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  errorIconBox: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FFE5E5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#100525',
    marginTop: 4,
  },
  errorText: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 19,
    fontWeight: '600',
  },
  retryButton: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: PINK,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  retryText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  secondaryText: { color: PINK, fontWeight: '900', fontSize: 13 },

  // ── Top row ──
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
  chipPill: {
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
  chipText: { color: PINK, fontWeight: '900', fontSize: 11 },

  // Pink "how it works" explainer below the top chip. Sits above the
  // header card on OPEN jobs only.
  howItWorksCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: PINK_LIGHT,
    borderColor: PINK_BORDER,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  howItWorksText: {
    flex: 1,
    color: '#100525',
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 18,
  },
  howItWorksStrong: { color: PINK, fontWeight: '900' },

  // GOLD variant of the assigned-worker card — used while the job is
  // IN_PROGRESS so the "Assigned to <name>" surface reads as a warm
  // celebratory banner (per spec). COMPLETED jobs keep the original
  // neutral styling because the action is over.
  assignedCardGold: {
    backgroundColor: '#FFF6D9',
    borderColor: '#E0B344',
    shadowColor: '#C28A20',
    shadowOpacity: 0.15,
    shadowRadius: 16,
  },
  assignedIconBoxGold: {
    backgroundColor: '#FFE9A8',
    borderColor: '#E0B344',
  },

  // ── Header card ──
  headerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 20 : 16,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    gap: 12,
    shadowColor: PINK,
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
  },
  titleBlock: { gap: 8 },
  title: {
    fontSize: isWeb ? 28 : 22,
    fontWeight: '900',
    color: '#100525',
    lineHeight: isWeb ? 34 : 28,
  },
  headerMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
  },
  dotPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  dotPillText: { fontSize: 11, fontWeight: '800', color: '#1f2937' },
  statusBadge: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  statusText: { fontWeight: '900', color: '#100525', fontSize: 12 },
  openBadge: { backgroundColor: '#DFF8E8' },
  progressBadge: { backgroundColor: '#FFF3CD' },
  completedBadge: { backgroundColor: '#E6F0FF' },
  cancelledBadge: { backgroundColor: '#FFE5E5' },

  quickActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  quickButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: PINK,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  quickButtonText: { color: '#FFFFFF', fontWeight: '900', fontSize: 12.5 },
  quickGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#FFCDCD',
  },
  quickGhostText: { color: '#D80000', fontWeight: '900', fontSize: 12.5 },

  // ── Assigned card ──
  assignedCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 20 : 16,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    gap: 14,
    shadowColor: PINK,
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
  },
  assignedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  assignedIconBox: {
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assignedHeaderText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#100525',
  },
  assignedBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarLg: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  avatarLgPlaceholder: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: PINK_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  avatarLgText: { color: PINK, fontWeight: '900', fontSize: 18 },
  assignedName: { fontSize: 16, fontWeight: '900', color: '#100525' },
  assignedSub: { fontSize: 12, color: '#6B7280', fontWeight: '600', marginTop: 4 },
  assignedActions: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: 8,
  },
  assignedPrimary: {
    flex: isWeb ? 1 : undefined,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: PINK,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  assignedPrimaryText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },
  assignedGhost: {
    flex: isWeb ? 1 : undefined,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: PINK,
  },
  assignedGhostText: { color: PINK, fontWeight: '900', fontSize: 13 },

  // ── Section card (overview / description / requirements / skills) ──
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 20 : 16,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    gap: 12,
    shadowColor: PINK,
    shadowOpacity: 0.04,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 3 },
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#FFE9F2',
  },
  sectionIconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#100525',
  },
  sectionText: {
    fontSize: 14,
    lineHeight: 22,
    color: '#374151',
    fontWeight: '500',
  },

  // ── Info grid ──
  infoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  infoItem: {
    flexBasis: isWeb ? '32%' : '100%',
    flexGrow: 1,
    backgroundColor: '#FAFAFD',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  infoLabel: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    marginBottom: 4,
  },
  infoValue: { fontSize: 14, color: '#100525', fontWeight: '800' },

  // ── Skill tags ──
  skillRowLabel: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    marginBottom: 8,
  },
  skillRowEmpty: { fontSize: 13, color: '#9CA3AF', fontWeight: '600' },
  skillsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  skillTag: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  skillTagReq: { backgroundColor: '#FFF0F6', borderWidth: 1, borderColor: PINK_BORDER },
  skillTagNice: { backgroundColor: '#FFF7E5', borderWidth: 1, borderColor: '#FFE3A8' },
  skillTagText: { fontWeight: '800', fontSize: 12 },
  skillTagTextReq: { color: PINK },
  skillTagTextNice: { color: '#A55A00' },

  // ── Applicants ──
  emptyApplicants: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 16,
  },
  emptyApplicantsTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#100525',
  },
  emptyApplicantsText: {
    fontSize: 12.5,
    color: '#6B7280',
    fontWeight: '600',
    textAlign: 'center',
    maxWidth: 380,
    lineHeight: 18,
  },
  inlineError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFE5E5',
    borderRadius: 12,
    padding: 10,
  },
  inlineErrorText: {
    flex: 1,
    color: '#9F1414',
    fontSize: 12,
    fontWeight: '700',
  },
  inlineRetryBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: PINK,
    borderRadius: 999,
  },
  inlineRetryText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },

  applicantList: { gap: 12 },
  applicantCard: {
    backgroundColor: '#FAFAFD',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
    gap: 12,
  },
  applicantTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: { width: 48, height: 48, borderRadius: 24 },
  avatarPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: PINK_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  avatarText: { color: PINK, fontWeight: '900', fontSize: 16 },
  applicantInfo: { flex: 1, gap: 4 },
  applicantName: { fontSize: 14, fontWeight: '900', color: '#100525' },
  applicantMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  miniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  miniPillText: { color: '#1f2937', fontSize: 10.5, fontWeight: '800' },
  matchWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  matchTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF0F6',
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  matchTagText: { color: PINK, fontWeight: '800', fontSize: 11 },
  noMatchText: { color: '#9CA3AF', fontWeight: '700', fontSize: 12 },
  applicantActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  assignBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: PINK,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    flexGrow: 1,
    flexBasis: isWeb ? '0%' : '100%',
  },
  assignBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 12.5 },
  rejectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#FFCDCD',
    flexGrow: 1,
    flexBasis: isWeb ? '0%' : '100%',
  },
  rejectBtnText: { color: '#D80000', fontWeight: '900', fontSize: 12.5 },
  viewProfileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: PINK,
    flexGrow: 1,
    flexBasis: isWeb ? '0%' : '100%',
  },
  viewProfileBtnText: { color: PINK, fontWeight: '900', fontSize: 12 },
  btnDisabled: { opacity: 0.6 },

  // ── Cancelled card ──
  cancelledCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFE5E5',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#FFCDCD',
  },
  cancelledText: { flex: 1, color: '#9F1414', fontSize: 13, fontWeight: '800' },

  // ── Applicant pick + assign UI ──
  applicantPickHint: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '700',
    lineHeight: 17,
    marginBottom: 6,
  },
  applicantPickHintStrong: { color: '#FF0A6C', fontWeight: '900' },
  // Highlight ring when an applicant card is the one the user picked.
  applicantCardPicked: {
    borderColor: '#FF0A6C',
    backgroundColor: '#FFF0F6',
    borderWidth: 1.5,
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  pickedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    backgroundColor: '#FF0A6C',
    borderRadius: 999,
  },
  pickedChipText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  // Section-wide Assign button at the very end of the applicants list.
  assignBigBtn: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#FF0A6C',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  assignBigBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 14 },

  // Bottom Danger Zone card — Delete sits here so the action lives in
  // ONE clear, distinct surface instead of being mixed in with the
  // status buttons above.
  dangerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 18 : 14,
    borderWidth: 1.5,
    borderColor: '#FFCDCD',
    gap: 10,
    marginTop: 8,
  },
  dangerCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dangerCardTitle: { fontSize: 12.5, fontWeight: '900', color: '#9F1414' },
  dangerCardText: {
    color: '#6B7280',
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
  },
  deleteJobBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#B91C1C',
  },
  deleteJobBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },
});
