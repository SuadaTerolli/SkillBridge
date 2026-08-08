/**
 * Job detail page — ported from /student/jobs/[id].tsx so the
 * other-user role gets the same auth header on /api/jobs/{id} fetch,
 * the incoming JobRequest Accept/Decline banner, and the null-safe
 * unpaid-job rendering. Endpoints under /api/jobs/* are role-
 * agnostic, so the only edits are route push paths.
 *
 * Original docblock:
 * Job detail page.
 *
 * Wider, more organized redesign with proper sections:
 *  • Header card — title + status pills + meta (location / pay / hours).
 *  • Business strip — clickable, deep-links to /student/businesses/[id].
 *  • Gold "You're requested" banner + Accept-request button when the
 *    student has a PENDING JobRequest for THIS job. Replaces the
 *    standard Apply button.
 *  • Standard Apply CTA + application-status badge otherwise.
 *  • Description, Requirements, Required / Nice-to-have skill chips.
 */
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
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
} from 'react-native';
import { prettyAlert } from '@/components/PrettyAlert';
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;
const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

type Skill = { id: number; name: string };

type JobDetail = {
  id: string;
  businessId: string;
  businessName: string;
  businessLogoUrl: string | null;
  title: string;
  location: string | null;
  isRemote: boolean;
  wageAmount: number | null;
  wageType: string | null;
  currency: string | null;
  deadline: string | null;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | string;
  requiredSkills: Skill[];
  niceToHaveSkills: Skill[];
  description: string;
  requirements: string | null;
  estimatedHoursPerWeek: number | null;
  estimatedDurationDays: number | null;
  startDate: string | null;
  userApplicationStatus: string | null;
  business?: { id: string; businessName: string; logoUrl: string | null };
};

type IncomingRequest = {
  id: string;
  jobId: string;
  status: string;
  businessName?: string | null;
};

export default function JobDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();

  const [job, setJob] = useState<JobDetail | null>(null);
  const [incoming, setIncoming] = useState<IncomingRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [acceptingRequest, setAcceptingRequest] = useState(false);
  const [decliningRequest, setDecliningRequest] = useState(false);
  const [error, setError] = useState('');

  useFocusEffect(
    useCallback(() => {
      if (id) {
        fetchJobDetails();
        fetchIncomingRequestForThisJob();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]),
  );

  const fetchJobDetails = async () => {
    try {
      setLoading(true);
      setError('');

      const token = await getAccessToken();
      const headers: Record<string, string> = token
        ? { Authorization: `Bearer ${token}` }
        : {};

      const response = await fetch(`${API_URL}/api/jobs/${id}`, { headers });
      if (!response.ok) {
        const txt = await response.text().catch(() => '');
        let detail = `HTTP ${response.status}`;
        try { detail = JSON.parse(txt).message || detail; } catch { /* keep */ }
        throw new Error(detail);
      }
      const data: JobDetail = await response.json();
      setJob(data);
    } catch (e: any) {
      console.log('Job detail fetch error:', e);
      setError(e?.message || 'Could not load job details.');
    } finally {
      setLoading(false);
    }
  };

  /**
   * Load every JobRequest sent to THIS worker and pick the PENDING one
   * that matches this job. Drives the gold "you're requested" banner +
   * the Accept-request flow.
   */
  const fetchIncomingRequestForThisJob = async () => {
    if (!id) return;
    try {
      const token = await getAccessToken();
      if (!token) { setIncoming(null); return; }
      const res = await fetch(`${API_URL}/api/jobs/my-incoming-requests`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) { setIncoming(null); return; }
      const list: any[] = await res.json();
      const match = (Array.isArray(list) ? list : []).find((r) =>
        String(r.jobId) === String(id)
        && String(r.status).toUpperCase() === 'PENDING');
      setIncoming(match ? {
        id: String(match.id),
        jobId: String(match.jobId),
        status: String(match.status),
        businessName: match.businessName ?? null,
      } : null);
    } catch (err) {
      console.log('fetchIncomingRequestForThisJob:', err);
      setIncoming(null);
    }
  };

  const respondToRequest = async (accept: boolean) => {
    if (!incoming) return;
    try {
      if (accept) setAcceptingRequest(true); else setDecliningRequest(true);
      const token = await getAccessToken();
      if (!token) {
        await prettyAlert({
          title: 'Sign in required',
          message: 'Please sign in again to respond.',
          kind: 'warning',
        });
        return;
      }
      const res = await fetch(
        `${API_URL}/api/jobs/job-requests/${incoming.id}/respond`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ accept }),
        },
      );
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        let detail = `HTTP ${res.status}`;
        try { detail = JSON.parse(txt).message || detail; } catch { /* keep */ }
        throw new Error(detail);
      }
      await prettyAlert({
        title: accept ? 'Request accepted!' : 'Request declined',
        message: accept
          ? "You've accepted the invite — the business has been notified and the job is now yours."
          : 'The business has been notified that you declined.',
        kind: accept ? 'success' : 'info',
      });
      fetchJobDetails();
      fetchIncomingRequestForThisJob();
    } catch (err: any) {
      prettyAlert({
        title: accept ? 'Could not accept request' : 'Could not decline request',
        message: err?.message || 'Something went wrong.',
        kind: 'error',
      });
    } finally {
      setAcceptingRequest(false);
      setDecliningRequest(false);
    }
  };

  const applyToJob = async () => {
    if (!id) {
      prettyAlert({
        title: 'Could not identify the job',
        message: 'Please reopen this page from the jobs list.',
        kind: 'warning',
      });
      return;
    }
    setApplying(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        await prettyAlert({
          title: 'Sign in required',
          message: 'You need to sign in before applying for a job.',
          kind: 'warning',
        });
        router.push('/auth/sign-in');
        return;
      }
      const res = await fetch(`${API_URL}/api/jobs/${id}/apply`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let detail = `HTTP ${res.status}`;
        try { detail = JSON.parse(text)?.message || detail; } catch {
          if (text) detail = text;
        }
        prettyAlert({ title: 'Could not apply', message: detail, kind: 'error' });
        return;
      }
      await prettyAlert({
        title: 'Application submitted!',
        message: "You'll get a notification as soon as the business responds.",
        kind: 'success',
      });
      fetchJobDetails();
    } catch (err: any) {
      prettyAlert({
        title: 'Could not apply',
        message: err?.message || 'Something went wrong.',
        kind: 'error',
      });
    } finally {
      setApplying(false);
    }
  };

  // ─── render ───
  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={PINK} />
          <Text style={styles.centerText}>Loading job...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error || !job) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={32} color="#D80000" />
          <Text style={styles.errorText}>{error || 'Job not found.'}</Text>
          <Pressable style={styles.retryButton} onPress={fetchJobDetails}>
            <Ionicons name="reload" size={14} color="#FFFFFF" />
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const openBusiness = () => {
    const targetId = job.businessId || job.business?.id;
    if (!targetId) return;
    router.push(`/other-user/businesses/${targetId}` as any);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.page}>
          {/* Top row — back chip + role chip */}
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

          {/* GOLD "you've been requested" banner — visible only when the
              student has a PENDING incoming request for THIS job. */}
          {incoming ? (
            <View style={styles.requestedBanner}>
              <View style={styles.requestedBannerIconBox}>
                <Ionicons name="mail-open" size={14} color="#7A4A00" />
              </View>
              <Text style={styles.requestedBannerText}>
                <Text style={styles.requestedBannerStrong}>
                  {incoming.businessName || 'A business'}
                </Text>{' '}
                has requested you for this job. Tap{' '}
                <Text style={styles.requestedBannerStrong}>Accept request</Text>{' '}
                to take it.
              </Text>
            </View>
          ) : null}

          {/* Header card — title + meta pills + business strip */}
          <View style={styles.headerCard}>
            <Text style={styles.title}>{job.title}</Text>

            <View style={styles.metaRow}>
              <StatusBadge status={job.status} />
              <MetaPill
                icon="location-outline"
                text={job.isRemote ? 'Remote' : (job.location || 'Not specified')}
              />
              {(job.wageAmount !== null && job.wageAmount !== undefined) ? (
                <MetaPill
                  icon="cash-outline"
                  text={`${formatCurrency(job.currency)}${job.wageAmount}${
                    job.wageType ? ` / ${formatWageType(job.wageType)}` : ''
                  }`}
                />
              ) : null}
              {job.deadline ? (
                <MetaPill
                  icon="alarm-outline"
                  text={`Apply by ${formatDate(job.deadline)}`}
                />
              ) : null}
            </View>

            {/* Business strip — clickable card-row that deep-links to
                the business profile. Bigger hit target than the old
                tiny "View Profile +" text link. */}
            <Pressable
              style={({ pressed }) => [
                styles.businessRow,
                pressed && { opacity: 0.92 },
              ]}
              onPress={openBusiness}
            >
              {job.businessLogoUrl ? (
                <Image source={{ uri: job.businessLogoUrl }} style={styles.logo} />
              ) : (
                <View style={styles.logoPlaceholder}>
                  <Ionicons name="business" size={18} color="#FFFFFF" />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.businessName} numberOfLines={1}>
                  {job.businessName || 'Business'}
                </Text>
                <Text style={styles.viewProfile}>View profile</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={PINK} />
            </Pressable>

            {/* CTA — three possible states:
                  • Incoming PENDING request → Accept + Decline pair
                  • User already applied → status pill (no CTA)
                  • Otherwise → standard Apply CTA */}
            {incoming ? (
              <View style={styles.ctaRow}>
                <Pressable
                  style={({ pressed }) => [
                    styles.acceptButton,
                    pressed && { opacity: 0.9 },
                    (acceptingRequest || decliningRequest) && { opacity: 0.6 },
                  ]}
                  onPress={() => respondToRequest(true)}
                  disabled={acceptingRequest || decliningRequest}
                >
                  {acceptingRequest ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="checkmark" size={15} color="#FFFFFF" />
                      <Text style={styles.acceptButtonText}>Accept request</Text>
                    </>
                  )}
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.declineButton,
                    pressed && { opacity: 0.9 },
                    (acceptingRequest || decliningRequest) && { opacity: 0.6 },
                  ]}
                  onPress={() => respondToRequest(false)}
                  disabled={acceptingRequest || decliningRequest}
                >
                  {decliningRequest ? (
                    <ActivityIndicator color="#D80000" />
                  ) : (
                    <>
                      <Ionicons name="close" size={15} color="#D80000" />
                      <Text style={styles.declineButtonText}>Decline</Text>
                    </>
                  )}
                </Pressable>
              </View>
            ) : job.userApplicationStatus ? (
              <View
                style={[
                  styles.statusBox,
                  applicationStatusStyle(job.userApplicationStatus),
                ]}
              >
                <Ionicons
                  name={applicationStatusIcon(job.userApplicationStatus)}
                  size={15}
                  color="#100525"
                />
                <Text style={styles.statusText}>
                  {applicationStatusCopy(job.userApplicationStatus)}
                </Text>
              </View>
            ) : (
              <Pressable
                style={({ pressed }) => [
                  styles.applyButton,
                  pressed && { opacity: 0.9 },
                  applying && { opacity: 0.6 },
                ]}
                onPress={applyToJob}
                disabled={applying}
              >
                {applying ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="send" size={15} color="#FFFFFF" />
                    <Text style={styles.applyText}>Apply</Text>
                  </>
                )}
              </Pressable>
            )}
          </View>

          {/* Info grid */}
          <View style={styles.section}>
            <SectionHeader icon="document-text-outline" title="Overview" />
            <View style={styles.infoGrid}>
              <InfoTile label="Hours / week" value={
                job.estimatedHoursPerWeek
                  ? `${job.estimatedHoursPerWeek} hours`
                  : 'Not specified'
              } />
              <InfoTile label="Duration" value={
                job.estimatedDurationDays
                  ? `${job.estimatedDurationDays} days`
                  : 'Not specified'
              } />
              <InfoTile label="Start date" value={formatDate(job.startDate)} />
              <InfoTile label="Deadline" value={formatDate(job.deadline)} />
              <InfoTile label="Work mode" value={job.isRemote ? 'Remote' : 'On-site'} />
              <InfoTile label="Wage" value={
                (job.wageAmount !== null && job.wageAmount !== undefined)
                  ? `${formatCurrency(job.currency)}${job.wageAmount}${job.wageType ? ` / ${formatWageType(job.wageType)}` : ''}`
                  : 'Unpaid / volunteer'
              } />
            </View>
          </View>

          <View style={styles.section}>
            <SectionHeader icon="reader-outline" title="Description" />
            <Text style={styles.sectionText}>{job.description}</Text>
          </View>

          {job.requirements ? (
            <View style={styles.section}>
              <SectionHeader icon="checkmark-circle-outline" title="Requirements" />
              <Text style={styles.sectionText}>{job.requirements}</Text>
            </View>
          ) : null}

          <View style={styles.section}>
            <SectionHeader icon="ribbon-outline" title="Skills" />
            <SkillRow label="Required" skills={job.requiredSkills} required />
            <SkillRow label="Nice to have" skills={job.niceToHaveSkills} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// ───────── helpers ─────────

function StatusBadge({ status }: { status: string }) {
  return (
    <View style={[styles.statusBadge, statusBadgeStyle(status)]}>
      <Text style={styles.statusBadgeText}>{formatText(status)}</Text>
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
      <Text style={styles.metaPillText} numberOfLines={1}>{text}</Text>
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

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoTile}>
      <Text style={styles.infoTileLabel}>{label}</Text>
      <Text style={styles.infoTileValue}>{value}</Text>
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
      {(!skills || skills.length === 0) ? (
        <Text style={styles.skillRowEmpty}>None</Text>
      ) : (
        <View style={styles.skillsWrap}>
          {skills.map((skill) => (
            <View
              key={skill.id}
              style={[
                styles.skillBadge,
                required ? styles.skillBadgeReq : styles.skillBadgeNice,
              ]}
            >
              <Text
                style={[
                  styles.skillText,
                  required ? styles.skillTextReq : styles.skillTextNice,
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

function formatCurrency(currency: string | null) {
  if (!currency || currency === 'EUR') return '€';
  if (currency === 'USD') return '$';
  return currency + ' ';
}

function formatWageType(type: string | null) {
  if (!type) return '';
  return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}

function formatText(text: string) {
  return text
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatDate(date: string | null) {
  if (!date) return 'Not specified';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString();
}

function statusBadgeStyle(status: string) {
  switch (status) {
    case 'OPEN': return styles.openBadge;
    case 'IN_PROGRESS': return styles.progressBadge;
    case 'COMPLETED': return styles.completedBadge;
    case 'CANCELLED': return styles.cancelledBadge;
    default: return styles.openBadge;
  }
}

function applicationStatusStyle(status: string) {
  switch (status.toUpperCase()) {
    case 'ACCEPTED': return styles.statusAccepted;
    case 'REJECTED': return styles.statusRejected;
    default: return styles.statusPending;
  }
}

function applicationStatusIcon(status: string): keyof typeof Ionicons.glyphMap {
  switch (status.toUpperCase()) {
    case 'ACCEPTED': return 'checkmark-circle';
    case 'REJECTED': return 'close-circle';
    default: return 'time-outline';
  }
}

function applicationStatusCopy(status: string) {
  switch (status.toUpperCase()) {
    case 'ACCEPTED': return 'Application accepted — the business chose you!';
    case 'REJECTED': return 'Application not selected this time.';
    default: return 'Application pending — waiting for the business to respond.';
  }
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFF7FB' },
  scrollContent: { paddingBottom: 60 },
  page: {
    width: '100%',
    // Wider canvas per user request — 520 was too narrow on a laptop
    // and made every section feel cramped. 1000 brings parity with the
    // business-side job detail page.
    maxWidth: isWeb ? 1000 : undefined,
    alignSelf: 'center',
    paddingHorizontal: isWeb ? 28 : 14,
    paddingTop: 12,
    gap: 14,
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 10,
  },
  centerText: { fontSize: 13, color: '#6B7280' },

  // Top row
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  backButton: {
    width: 36, height: 36, borderRadius: 12,
    backgroundColor: PINK_LIGHT, borderWidth: 1, borderColor: PINK_BORDER,
    alignItems: 'center', justifyContent: 'center',
  },
  chipPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999,
    backgroundColor: PINK_LIGHT, borderWidth: 1, borderColor: PINK_BORDER,
  },
  chipText: { color: PINK, fontWeight: '900', fontSize: 11 },

  // Gold "you're requested" banner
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
  },
  requestedBannerIconBox: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: '#FFE9A8',
    alignItems: 'center', justifyContent: 'center',
  },
  requestedBannerText: {
    flex: 1, color: '#7A4A00', fontSize: 12.5,
    fontWeight: '700', lineHeight: 18,
  },
  requestedBannerStrong: { color: '#5A3700', fontWeight: '900' },

  // Header card
  headerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18, padding: isWeb ? 20 : 16,
    borderWidth: 1, borderColor: '#FFE9F2',
    gap: 14,
    shadowColor: PINK, shadowOpacity: 0.05, shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
  },
  title: {
    fontSize: isWeb ? 28 : 22,
    lineHeight: isWeb ? 34 : 28,
    fontWeight: '900', color: '#100525',
  },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  statusBadge: { paddingVertical: 5, paddingHorizontal: 12, borderRadius: 999 },
  statusBadgeText: { fontWeight: '900', color: '#100525', fontSize: 11.5 },
  openBadge: { backgroundColor: '#DFF8E8' },
  progressBadge: { backgroundColor: '#FFF3CD' },
  completedBadge: { backgroundColor: '#E6F0FF' },
  cancelledBadge: { backgroundColor: '#FFE5E5' },
  metaPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999,
    backgroundColor: '#FAFAFD',
    borderWidth: 1, borderColor: '#ECECF2',
  },
  metaPillText: { fontSize: 11, fontWeight: '800', color: '#1f2937' },

  businessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1, borderColor: PINK_BORDER,
    borderRadius: 14, padding: 12,
  },
  logo: {
    width: 44, height: 44, borderRadius: 12, backgroundColor: '#FFFFFF',
  },
  logoPlaceholder: {
    width: 44, height: 44, borderRadius: 12, backgroundColor: PINK,
    alignItems: 'center', justifyContent: 'center',
  },
  businessName: { fontSize: 14, fontWeight: '900', color: '#100525' },
  viewProfile: {
    fontSize: 12, color: PINK, fontWeight: '900', marginTop: 2,
  },

  // CTA row
  ctaRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  acceptButton: {
    flex: 1, flexBasis: isWeb ? '0%' : '100%',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 13, paddingHorizontal: 16, borderRadius: 14,
    backgroundColor: PINK,
  },
  acceptButtonText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13.5 },
  declineButton: {
    flex: 1, flexBasis: isWeb ? '0%' : '100%',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 13, paddingHorizontal: 16, borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5, borderColor: '#FFCDCD',
  },
  declineButtonText: { color: '#D80000', fontWeight: '900', fontSize: 13.5 },

  applyButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    height: 50, borderRadius: 14, backgroundColor: PINK,
  },
  applyText: { color: '#FFFFFF', fontWeight: '900', fontSize: 14 },

  statusBox: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 14, paddingVertical: 14, paddingHorizontal: 14,
  },
  statusText: { color: '#100525', fontSize: 13, fontWeight: '800', textAlign: 'center' },
  statusAccepted: { backgroundColor: '#DFF8E8' },
  statusRejected: { backgroundColor: '#FFE5E5' },
  statusPending: { backgroundColor: '#FFF3CD' },

  // Section card
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18, padding: isWeb ? 20 : 16,
    borderWidth: 1, borderColor: '#FFE9F2',
    shadowColor: PINK, shadowOpacity: 0.04, shadowRadius: 12,
    shadowOffset: { width: 0, height: 3 },
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingBottom: 10,
    borderBottomWidth: 1, borderBottomColor: '#FFE9F2',
  },
  sectionIconBox: {
    width: 26, height: 26, borderRadius: 8,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1, borderColor: PINK_BORDER,
    alignItems: 'center', justifyContent: 'center',
  },
  sectionTitle: { fontSize: 13.5, fontWeight: '900', color: '#100525' },
  sectionText: {
    fontSize: 14, lineHeight: 22, color: '#374151', fontWeight: '500',
  },

  // Info tiles
  infoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  infoTile: {
    flexBasis: isWeb ? '32%' : '100%',
    flexGrow: 1,
    backgroundColor: '#FAFAFD',
    borderRadius: 12, padding: 12,
    borderWidth: 1, borderColor: '#ECECF2',
  },
  infoTileLabel: {
    fontSize: 11, color: '#6B7280', fontWeight: '800',
    textTransform: 'uppercase', letterSpacing: 0.3, marginBottom: 4,
  },
  infoTileValue: { fontSize: 14, color: '#100525', fontWeight: '800' },

  // Skill chips
  skillRowLabel: {
    fontSize: 11, color: '#6B7280', fontWeight: '800',
    textTransform: 'uppercase', letterSpacing: 0.3, marginBottom: 8,
  },
  skillRowEmpty: { fontSize: 13, color: '#9CA3AF', fontWeight: '600' },
  skillsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  skillBadge: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999 },
  skillBadgeReq: {
    backgroundColor: '#FFF0F6', borderWidth: 1, borderColor: PINK_BORDER,
  },
  skillBadgeNice: {
    backgroundColor: '#FFF7E5', borderWidth: 1, borderColor: '#FFE3A8',
  },
  skillText: { fontWeight: '800', fontSize: 12 },
  skillTextReq: { color: PINK },
  skillTextNice: { color: '#A55A00' },

  errorText: {
    fontSize: 14, color: '#9F1414', fontWeight: '700',
    textAlign: 'center', maxWidth: 480,
  },
  retryButton: {
    marginTop: 6,
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: 12, backgroundColor: PINK,
  },
  retryText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
});
