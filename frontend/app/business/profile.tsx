import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import BusinessMapView from '@/components/BusinessMapView';
import { prettyAlert } from '@/components/PrettyAlert';
import MediaViewer, { MediaKind, downloadMedia } from '@/components/MediaViewer';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { signOutAndGo, supabase } from '@/lib/supabase';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const TEXT_DARK = '#100525';
const TEXT_MUTED = '#6B7280';

type BusinessProfile = {
  id: string;
  email: string;
  authProvider: string | null;
  businessName: string;
  contactPersonName: string | null;
  phone: string | null;
  logoUrl: string | null;
  description: string | null;
  industry: string | null;
  websiteUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  businessAddress: string | null;
  businessCity: string | null;
  businessCountry: string | null;
  postalCode: string | null;
  taxId: string | null;
  companySize: string | null;
  foundedYear: number | null;
  averageStars: number | null;
  reviewCount: number;
  latitude: number | string | null;
  longitude: number | string | null;
  /** Computed metadata fields the backend ships on the owning view. */
  isActive?: boolean | null;
  lastLoginAt?: string | null;
  createdAt?: string | null;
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
  assignedUserId: string | null;
  assignedUserType: 'STUDENT' | 'OTHER_USER' | null;
  assignedUserName?: string;
  completedAt: string | null;
};

type Worker = {
  id: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  userType: 'student' | 'other_user';
};

export default function BusinessProfileScreen() {
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [completedJobs, setCompletedJobs] = useState<CompletedJob[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  // In-app media viewer state (logo / future doc previews).
  const [viewer, setViewer] = useState<{
    visible: boolean;
    url: string | null;
    kind: MediaKind;
    title?: string;
  }>({ visible: false, url: null, kind: 'avatar' });
  const closeViewer = () => setViewer((v) => ({ ...v, visible: false }));
  const [subscriptionEnded, setSubscriptionEnded] = useState(false);
  const [subscriptionEndedAt, setSubscriptionEndedAt] = useState<string | null>(
    null,
  );
  const { width } = useWindowDimensions();
  const twoColumn = width >= 820;

  useEffect(() => {
    loadProfile();
    checkSubscription();
  }, []);

  const checkSubscription = async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(`${API_URL}/api/subscriptions/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setSubscriptionEnded(true);
        return;
      }
      const sub = await res.json();
      const ended =
        !sub ||
        (sub.status && sub.status !== 'ACTIVE') ||
        (sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) < new Date());
      setSubscriptionEnded(!!ended);
      setSubscriptionEndedAt(sub?.currentPeriodEnd ?? null);
    } catch { /* ignore */ }
  };

  const buildHeaders = async (): Promise<Record<string, string>> => {
    const token = await getAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const loadProfile = async () => {
    try {
      setLoading(true);
      const headers = await buildHeaders();

      const profileResponse = await fetch(`${API_URL}/api/businesses/me`, {
        headers,
      });
      if (!profileResponse.ok) {
        throw new Error('Failed to load business profile');
      }

      const businessData: BusinessProfile = await profileResponse.json();
      setProfile(businessData);

      const reviewsResponse = await fetch(
        `${API_URL}/api/reviews/user/business/${businessData.id}`,
        { headers },
      );
      if (reviewsResponse.ok) {
        const reviewsData = await reviewsResponse.json();
        setReviews(reviewsData);
      }

      const jobsResponse = await fetch(`${API_URL}/api/jobs/my-jobs`, { headers });
      if (jobsResponse.ok) {
        const jobsData = await jobsResponse.json();
        const completed = jobsData.filter((job: any) => job.status === 'COMPLETED');

        const detailedCompletedJobs: CompletedJob[] = await Promise.all(
          completed.map(async (job: any) => {
            const detailResponse = await fetch(`${API_URL}/api/jobs/${job.id}`, {
              headers,
            });
            if (!detailResponse.ok) {
              return {
                id: job.id,
                title: job.title,
                assignedUserId: null,
                assignedUserType: null,
                completedAt: null,
              };
            }
            const detail = await detailResponse.json();
            return {
              id: detail.id,
              title: detail.title,
              assignedUserId: detail.assignedUserId,
              assignedUserType: detail.assignedUserType,
              completedAt: detail.completedAt,
            };
          }),
        );

        const jobsWithWorkers = await attachWorkerNames(detailedCompletedJobs);
        setCompletedJobs(jobsWithWorkers);
      }
    } catch (error) {
      console.log(error);
      void prettyAlert({ title: "Couldn't load profile", message: 'Please try again in a moment.', kind: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const attachWorkerNames = async (jobs: CompletedJob[]) => {
    const uniqueWorkers: Worker[] = [];
    const updatedJobs = await Promise.all(
      jobs.map(async (job) => {
        if (!job.assignedUserId || !job.assignedUserType) return job;
        const userType =
          job.assignedUserType === 'STUDENT' ? 'student' : 'other_user';
        const path =
          userType === 'student'
            ? `/api/students/${job.assignedUserId}/public`
            : `/api/other-users/${job.assignedUserId}/public`;
        try {
          const response = await fetch(`${API_URL}${path}`);
          if (!response.ok) return job;
          const user = await response.json();
          const worker: Worker = {
            id: user.id,
            firstName: user.firstName,
            lastName: user.lastName,
            avatarUrl: user.avatarUrl,
            userType,
          };
          if (!uniqueWorkers.some((w) => w.id === worker.id)) {
            uniqueWorkers.push(worker);
          }
          return {
            ...job,
            assignedUserName: `${user.firstName} ${user.lastName}`,
          };
        } catch {
          return job;
        }
      }),
    );
    setWorkers(uniqueWorkers);
    return updatedJobs;
  };

  const openWebsite = async () => {
    if (!profile?.websiteUrl) return;
    const url = profile.websiteUrl.startsWith('http')
      ? profile.websiteUrl
      : `https://${profile.websiteUrl}`;
    await Linking.openURL(url);
  };

  /** Fetch the job-history PDF and let the user save it.
   *  Web: blob → <a download> for an immediate save.
   *  Native: blob → data:URL → in-app browser tab so the system PDF
   *  viewer can take over with native save / share controls. */
  const downloadJobHistoryPdf = async () => {
    try {
      setDownloadingPdf(true);
      const headers = await buildHeaders();
      const response = await fetch(`${API_URL}/api/users/me/history/pdf`, {
        headers,
      });
      if (!response.ok) throw new Error('Failed to download PDF');

      if (Platform.OS === 'web') {
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'job-history.pdf';
        link.click();
        URL.revokeObjectURL(url);
        return;
      }
      const blob = await response.blob();
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = String(reader.result);
        await downloadMedia(dataUrl, 'job-history.pdf');
      };
      reader.readAsDataURL(blob);
    } catch (error) {
      console.log(error);
      void prettyAlert({ title: "Couldn't download PDF", message: 'Please try again in a moment.', kind: 'error' });
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={PINK} />
        <Text style={styles.centerText}>Loading profile…</Text>
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>Profile not found.</Text>
      </View>
    );
  }

  // Map gating — only when both coords are numeric.
  const lat = Number(profile.latitude);
  const lng = Number(profile.longitude);
  const showMap =
    profile.latitude != null &&
    profile.longitude != null &&
    profile.latitude !== '' &&
    profile.longitude !== '' &&
    !Number.isNaN(lat) &&
    !Number.isNaN(lng);

  const sizeLabel = formatCompanySize(profile.companySize);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.scrollInner}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.page}>
        {/* TOP ROW — role chip. No back button: business profile is its own
            tab in the layout, not a pushed screen. */}
        <View style={styles.topRow}>
          <View style={styles.headerChip}>
            <Ionicons name="business-outline" size={12} color={PINK} />
            <Text style={styles.headerChipText}>Business profile</Text>
          </View>
        </View>

        {/* GOLDEN SUBSCRIPTION-VALIDITY LINE — identical structure to
            the student profile's "free account valid until …" and
            the other-user profile's "paid plan active until …". Slim
            gold one-liner at the top showing the period end with the
            hour; flips to a red palette and adds a Renew pill (which
            routes to /choose-plan?type=business) inside the row once
            the user enters the last 7 days OR after the plan lapses.
            Outside that window the line is purely informational and
            no actions are rendered. */}
        {(() => {
          const expiry = formatSubscriptionExpiry(
            subscriptionEndedAt,
            subscriptionEnded,
          );
          // Skip the line when there's no subscription record yet —
          // /choose-plan already prompts the business to subscribe.
          if (expiry.pending) return null;
          const inWindow = expiry.past || expiry.withinDays <= 7;
          return (
            <View
              style={[
                styles.validityLine,
                expiry.past && styles.validityLinePast,
              ]}
            >
              <Ionicons
                name="star"
                size={12}
                color={expiry.past ? '#D80000' : '#A35E00'}
              />
              <Text
                style={[
                  styles.validityLineText,
                  expiry.past && styles.validityLineTextPast,
                ]}
                numberOfLines={2}
              >
                {expiry.past ? (
                  <Text style={styles.validityLineBold}>
                    Subscription expired
                    {expiry.detail ? (
                      <Text style={styles.validityLineDate}> · {expiry.detail}</Text>
                    ) : null}
                    .
                  </Text>
                ) : (
                  <Text>
                    <Text style={styles.validityLineBold}>Business plan until </Text>
                    <Text style={styles.validityLineDate}>{expiry.detail}</Text>
                    <Text style={styles.validityLineHint}>. Renew anytime to extend.</Text>
                  </Text>
                )}
                {inWindow ? (
                  <Text style={styles.validityLineHint}>
                    {' '}Renewal window is open for the last 7 days — act now.
                  </Text>
                ) : null}
              </Text>
              {inWindow ? (
                <View style={styles.validityLineActions}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.validityLineBtn,
                      styles.validityLineBtnReapply,
                      pressed && { opacity: 0.85 },
                    ]}
                    onPress={() =>
                      router.push({
                        pathname: '/choose-plan',
                        params: { type: 'business' },
                      })
                    }
                    accessibilityLabel="Renew business subscription"
                  >
                    <Ionicons name="refresh" size={11} color="#FFFFFF" />
                    <Text style={styles.validityLineBtnText}>Renew</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        })()}

        {/* HERO */}
        <View style={styles.hero}>
          <View style={styles.heroAccent} pointerEvents="none" />
          <View style={styles.heroRow}>
            {profile.logoUrl ? (
              <Pressable
                onPress={() =>
                  setViewer({
                    visible: true,
                    url: profile.logoUrl,
                    kind: 'avatar',
                    title: 'Business logo',
                  })
                }
                style={({ pressed }) => [pressed && { opacity: 0.85 }]}
                accessibilityLabel="Open business logo"
              >
                <Image source={{ uri: profile.logoUrl }} style={styles.avatar} />
                <View style={styles.avatarBadge} pointerEvents="none">
                  <Ionicons name="expand-outline" size={10} color="#FFFFFF" />
                </View>
              </Pressable>
            ) : (
              <View style={styles.avatarFallback}>
                <Ionicons name="business-outline" size={32} color={PINK} />
              </View>
            )}
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.heroName} numberOfLines={2}>
                {profile.businessName}
              </Text>
              {profile.contactPersonName ? (
                <View style={styles.heroLine}>
                  <Ionicons
                    name="person-outline"
                    size={13}
                    color={TEXT_MUTED}
                  />
                  <Text style={styles.heroLineText}>
                    {profile.contactPersonName}
                  </Text>
                </View>
              ) : null}
              <View style={styles.chipRow}>
                {profile.industry ? (
                  <View style={styles.industryBadge}>
                    <Text style={styles.industryText}>{profile.industry}</Text>
                  </View>
                ) : null}
                <Pressable
                  style={({ pressed }) => [styles.ratingPill, pressed && { opacity: 0.85 }]}
                  onPress={() =>
                    router.push(`/reviews/business/${profile.id}` as any)
                  }
                  accessibilityRole="button"
                  accessibilityLabel="View all reviews"
                >
                  <Stars value={profile.averageStars || 0} />
                  <Text style={styles.ratingText}>
                    {profile.averageStars
                      ? profile.averageStars.toFixed(1)
                      : '0.0'}{' '}
                    · {profile.reviewCount || 0} reviews
                  </Text>
                  <Ionicons name="chevron-forward" size={11} color="#FF0A6C" />
                </Pressable>
              </View>
            </View>
          </View>
        </View>

        {/* The old red "Subscription expired" banner is gone — the
            golden validity line at the top of the page already covers
            the expired case (it flips to red copy + still surfaces
            the Renew action). One row instead of two, matching the
            student + other-user profiles. */}

        {/* DESCRIPTION — always rendered for layout consistency. Muted
            italic fallback when the business hasn't written one yet. */}
        <Section icon="document-text-outline" title="About this business">
          <Text
            style={[
              styles.description,
              !profile.description && styles.descriptionEmpty,
            ]}
          >
            {profile.description ||
              'No description added yet — open Edit Profile to tell people about the business.'}
          </Text>
        </Section>

        {/* LOCATION — full-width section that internally splits into
            two halves on a wide screen: the 4 stacked location fields
            on the left, the map parallel to them on the right. On a
            narrow viewport the two halves stack so each gets the full
            width. Matches the design spec: "after About this business
            add the location part, with 4 fields row by row in 1 side,
            and map on other side parallel to fields." */}
        <Section icon="location-outline" title="Location">
          <View
            style={[
              styles.locationSplit,
              !twoColumn && styles.locationSplitStacked,
            ]}
          >
            {/* LEFT half — 4 location fields stacked one per row. */}
            <View
              style={
                twoColumn ? styles.locationFields : { width: '100%' }
              }
            >
              {/* On WEB the 4 location fields stack one per row (so
                  they line up vertically with the map on their right).
                  On MOBILE — per the user's "in profile (just for
                  mobile) make country and city in 1 row, and postal
                  and address in 1 row" — the chips pair 2-up via the
                  default ChipGrid half-width layout. */}
              <ChipGrid>
                <Chip label="Country" value={profile.businessCountry} full={isWeb} />
                <Chip label="City" value={profile.businessCity} full={isWeb} />
                <Chip label="Postal Code" value={profile.postalCode} full={isWeb} />
                <Chip label="Address" value={profile.businessAddress} full={isWeb} />
              </ChipGrid>
            </View>

            {/* RIGHT half — the map, sized to match the fields column's
                height on a wide screen via flex:1. On a narrow viewport
                the map takes the full width below the fields. */}
            <View
              style={
                twoColumn ? styles.locationMapWrap : { width: '100%' }
              }
            >
              <View style={styles.mapBox}>
                {showMap ? (
                  <BusinessMapView
                    latitude={profile.latitude as any}
                    longitude={profile.longitude as any}
                    businessName={profile.businessName}
                  />
                ) : (
                  <View style={styles.mapPlaceholder}>
                    <Ionicons name="map-outline" size={28} color="#FF0A6C" />
                    <Text style={styles.mapPlaceholderTitle}>
                      No location pinned yet
                    </Text>
                    <Text style={styles.mapPlaceholderSub}>
                      Open Edit Profile and drop a pin on the map so customers
                      can find you.
                    </Text>
                  </View>
                )}
              </View>
            </View>
          </View>
        </Section>

        {/* TWO-COLUMN ROW — below Location.
              Column 1: Business details + Account status (2-up groups)
              Column 2: Contact */}
        <View style={[styles.twoCol, !twoColumn && styles.twoColStacked]}>
          {/* LEFT: Business details + Account status */}
          <View style={twoColumn ? styles.half : styles.full}>
            <Section icon="briefcase-outline" title="Business details">
              <ChipGrid>
                <Chip label="Industry" value={profile.industry} />
                <Chip
                  label="Founded"
                  value={
                    profile.foundedYear ? String(profile.foundedYear) : null
                  }
                />
                <Chip label="Company size" value={sizeLabel} />
                <Chip label="Tax ID" value={profile.taxId} />
                <Chip
                  label="Auth provider"
                  value={formatAuthProvider(profile.authProvider)}
                />
              </ChipGrid>
            </Section>

            {/* ACCOUNT STATUS — grouped 2-up per design feedback:
                  Row 1: Active + Reviews
                  Row 2: Member since + Last login
                Chips with `full=false` use the default half-width
                slot inside the ChipGrid. */}
            <Section icon="shield-checkmark-outline" title="Account status">
              <ChipGrid>
                <Chip
                  label="Active"
                  value={
                    profile.isActive === null || profile.isActive === undefined
                      ? null
                      : profile.isActive ? 'Yes' : 'No'
                  }
                />
                <Chip
                  label="Reviews"
                  value={`${profile.reviewCount || 0}`}
                />
                <Chip
                  label="Member since"
                  value={formatDate(profile.createdAt)}
                />
                <Chip
                  label="Last login"
                  value={formatDate(profile.lastLoginAt)}
                />
              </ChipGrid>
            </Section>
          </View>

          {/* RIGHT: Contact only — every contact field on its own row
              so long emails / URLs read naturally. */}
          <View style={twoColumn ? styles.half : styles.full}>
            <Section
              icon="call-outline"
              title="Contact"
              // Stretch to fill the right column so its height matches
              // the combined height of Business details + Account
              // status on the left column.
              style={isWeb ? styles.contactSectionStretch : undefined}
            >
              <ChipGrid>
                <Chip label="Contact person" value={profile.contactPersonName} full />
                <Chip label="Website" value={profile.websiteUrl} full />
                <Chip label="Account email" value={profile.email} full />
                <Chip label="Contact email" value={profile.contactEmail} full />
                <Chip label="Phone" value={profile.phone} full />
                <Chip label="Contact phone" value={profile.contactPhone} full />
              </ChipGrid>
              {profile.websiteUrl ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.linkRow,
                    pressed && styles.pressed,
                  ]}
                  onPress={openWebsite}
                >
                  <View style={styles.linkIcon}>
                    <Ionicons name="globe-outline" size={14} color={PINK} />
                  </View>
                  <Text
                    style={[styles.linkText, styles.linkUnderline]}
                    numberOfLines={1}
                  >
                    Visit website
                  </Text>
                  <Ionicons name="open-outline" size={14} color={PINK} />
                </Pressable>
              ) : null}
            </Section>
          </View>
        </View>

        {/* REVIEWS — the inline preview at the bottom of the profile
            was removed at the user's request. Reviews are still
            reachable via the rating pill in the hero (which navigates
            to /reviews/business/{id}), so nothing is hidden, just
            deduplicated. */}

        {/* COMPLETED JOBS */}
        {completedJobs.length > 0 ? (
          <Section
            icon="checkmark-done-outline"
            title={`Completed jobs (${completedJobs.length})`}
          >
            <View style={{ gap: 8 }}>
              {completedJobs.map((job) => (
                <View key={job.id} style={styles.completedCard}>
                  <Text style={styles.completedTitle} numberOfLines={1}>
                    {job.title}
                  </Text>
                  {job.assignedUserName ? (
                    <Text style={styles.completedSub} numberOfLines={1}>
                      Assigned to {job.assignedUserName}
                    </Text>
                  ) : null}
                  {job.completedAt ? (
                    <Text style={styles.completedDate}>
                      Completed {formatDate(job.completedAt)}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          </Section>
        ) : null}

        {/* WORKERS */}
        {workers.length > 0 ? (
          <Section icon="people-outline" title="People who worked with us">
            <View style={styles.workerGrid}>
              {workers.map((worker) => (
                <Pressable
                  key={worker.id}
                  style={({ pressed }) => [
                    styles.workerCard,
                    pressed && styles.pressed,
                  ]}
                  onPress={() =>
                    router.push({
                      pathname: '/business/search/[id]' as any,
                      params: { id: worker.id, type: worker.userType },
                    })
                  }
                >
                  {worker.avatarUrl ? (
                    <Image
                      source={{ uri: worker.avatarUrl }}
                      style={styles.workerAvatar}
                    />
                  ) : (
                    <View style={styles.workerAvatarFallback}>
                      <Text style={styles.workerAvatarText}>
                        {worker.firstName.charAt(0)}
                        {worker.lastName.charAt(0)}
                      </Text>
                    </View>
                  )}
                  <Text style={styles.workerName} numberOfLines={1}>
                    {worker.firstName} {worker.lastName}
                  </Text>
                </Pressable>
              ))}
            </View>
          </Section>
        ) : null}

        {/* ACTION TOOLBAR — compact horizontal pills. */}
        <View style={styles.actionsToolbar}>
          <Pressable
            style={({ pressed }) => [
              styles.actionPill,
              styles.actionPillPrimary,
              pressed && styles.pressed,
            ]}
            onPress={() => router.push('/business/edit-profile' as any)}
          >
            <Ionicons name="create-outline" size={14} color="#FFFFFF" />
            <Text style={styles.actionPillPrimaryText}>Edit profile</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.actionPill,
              styles.actionPillOutline,
              pressed && styles.pressed,
            ]}
            onPress={downloadJobHistoryPdf}
            disabled={downloadingPdf}
          >
            {downloadingPdf ? (
              <ActivityIndicator color={PINK} />
            ) : (
              <>
                <Ionicons name="download-outline" size={14} color={PINK} />
                <Text style={styles.actionPillOutlineText}>Job history PDF</Text>
              </>
            )}
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.actionPill,
              styles.actionPillDanger,
              pressed && styles.pressed,
            ]}
            onPress={() =>
              signOutAndGo(() => router.replace('/' as any))
            }
          >
            <Ionicons name="log-out-outline" size={14} color="#DC2626" />
            <Text style={styles.actionPillDangerText}>Sign out</Text>
          </Pressable>
        </View>
      </View>

      {/* In-app media viewer — opens when the user taps the logo. */}
      <MediaViewer
        visible={viewer.visible}
        url={viewer.url}
        kind={viewer.kind}
        title={viewer.title}
        onClose={closeViewer}
      />
    </ScrollView>
  );
}

/* ─── Components ─── */

function Section({
  icon,
  title,
  children,
  style,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  children: React.ReactNode;
  /** Override / extend the outer card style. Used by Contact on web
   *  to ask the section to grow (`flex:1`) so its height matches
   *  the combined height of Business details + Account status on
   *  the other side of the two-column row. */
  style?: any;
}) {
  return (
    <View style={[styles.section, style]}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionIconBox}>
          <Ionicons name={icon} size={15} color={PINK} />
        </View>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View>{children}</View>
    </View>
  );
}

function ChipGrid({ children }: { children: React.ReactNode }) {
  return <View style={styles.chipGrid}>{children}</View>;
}

function Chip({
  label,
  value,
  full,
}: {
  label: string;
  value?: string | number | null;
  full?: boolean;
}) {
  // Always render the slot so empty fields show a soft dash placeholder
  // instead of disappearing. Keeps the profile layout consistent.
  const hasValue = value !== null && value !== undefined && value !== '';
  return (
    <View style={[styles.fieldChip, full && styles.fieldChipFull]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text
        style={[styles.fieldValue, !hasValue && styles.fieldValueEmpty]}
        numberOfLines={3}
      >
        {hasValue ? String(value) : '—'}
      </Text>
    </View>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <View style={styles.starsRow}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Ionicons
          key={star}
          name={star <= Math.round(value) ? 'star' : 'star-outline'}
          size={12}
          color={PINK}
        />
      ))}
    </View>
  );
}

function formatDate(date?: string | null) {
  if (!date) return '';
  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Pretty-print the backend's auth-provider enum for display. */
function formatAuthProvider(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (raw === 'email') return 'Email & password';
  if (raw === 'google') return 'Google';
  return raw;
}

function formatCompanySize(raw: string | null): string | null {
  if (!raw) return null;
  switch (raw) {
    case 'SIZE_1_10': return '1 – 10 employees';
    case 'SIZE_11_50': return '11 – 50 employees';
    case 'SIZE_51_200': return '51 – 200 employees';
    case 'SIZE_201_500': return '201 – 500 employees';
    case 'SIZE_500_PLUS': return '500+ employees';
    default: return raw;
  }
}

/**
 * Subscription-expiry helper used by the golden validity line at the
 * top of this page. Mirrors the equivalent helper on the student and
 * other-user profiles so all three roles' top notice reads the same
 * shape and the same date format.
 *
 * Returns:
 *   • text     — short label (mostly used to derive the visible copy)
 *   • detail   — "Sun, May 24, 2026, 10:00 AM"-style human-readable
 *                end timestamp WITH hour, so the user knows the
 *                exact cutoff.
 *   • past     — true once the plan has lapsed (or `endedFlag` true)
 *   • pending  — true when there's no subscription record yet at all
 *   • withinDays — integer days until expiry (negative when past).
 *                  Used to decide whether to surface the Renew button.
 */
function formatSubscriptionExpiry(
  iso?: string | null,
  endedFlag?: boolean,
): { text: string; detail: string | null; past: boolean; pending: boolean; withinDays: number } {
  if (!iso) {
    return {
      text: endedFlag
        ? 'Subscription expired'
        : 'No active subscription yet',
      detail: null,
      past: !!endedFlag,
      pending: !endedFlag,
      withinDays: Number.POSITIVE_INFINITY,
    };
  }
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) {
    return {
      text: 'No expiry date set yet',
      detail: null,
      past: !!endedFlag,
      pending: !endedFlag,
      withinDays: Number.POSITIVE_INFINITY,
    };
  }
  const now = new Date();
  const msDiff = target.getTime() - now.getTime();
  const detail = target.toLocaleString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const withinDays = Math.floor(msDiff / (1000 * 60 * 60 * 24));
  const past = msDiff < 0 || !!endedFlag;
  return {
    text: past ? 'Subscription expired' : 'Business plan active until',
    detail,
    past,
    pending: false,
    withinDays,
  };
}

/* ─── Styles ─── */

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#FFF7FB' },
  scrollInner: { paddingBottom: 100 },
  page: {
    width: '100%',
    maxWidth: 1100,
    alignSelf: 'center',
    paddingHorizontal: isWeb ? 28 : 14,
    paddingTop: 14,
    gap: 12,
  },

  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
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

  /* ── Golden subscription-validity line ──
     Same palette + behaviour as the student profile's
     "free account valid until …" and the other-user profile's
     "paid plan active until …". Sits between the role chip and
     the hero card; flips to red once the plan has lapsed and
     surfaces a Renew pill in the last 7 days or after expiry. */
  validityLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FFF8E1',
    borderWidth: 1,
    borderColor: '#FCD34D',
    flexWrap: 'wrap',
  },
  validityLinePast: {
    backgroundColor: '#FFF0F0',
    borderColor: '#FFC8C8',
  },
  validityLineText: {
    flex: 1,
    minWidth: 200,
    color: '#5B3A00',
    fontSize: 12,
    lineHeight: 16,
  },
  validityLineTextPast: { color: '#7A1010' },
  validityLineBold: { fontWeight: '900' },
  validityLineDate: { fontWeight: '900' },
  validityLineHint: { fontWeight: '600', color: '#6B4A10' },
  validityLineActions: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
  validityLineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  validityLineBtnReapply: {
    backgroundColor: PINK,
    borderColor: PINK,
  },
  validityLineBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 11 },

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
    top: 0, left: 0, right: 0,
    height: 76,
    backgroundColor: PINK_LIGHT,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    position: 'relative',
  },
  avatar: {
    width: 74,
    height: 74,
    borderRadius: 22,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  avatarFallback: {
    width: 74,
    height: 74,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: PINK,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroName: {
    fontSize: isWeb ? 22 : 19,
    fontWeight: '900',
    color: TEXT_DARK,
  },
  heroLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  heroLineText: { fontSize: 12, color: TEXT_MUTED, fontWeight: '700' },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  industryBadge: {
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  industryText: { fontSize: 11, color: PINK, fontWeight: '900' },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  starsRow: { flexDirection: 'row', gap: 1 },
  ratingText: { fontSize: 11, color: TEXT_DARK, fontWeight: '800' },

  /* Expired banner */
  expiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: PINK,
    borderRadius: 16,
    padding: 14,
    shadowColor: PINK,
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  expiredTitle: { fontSize: 14, fontWeight: '900', color: '#FFFFFF', marginBottom: 2 },
  expiredText: {
    fontSize: 11.5,
    color: '#FFE7EF',
    lineHeight: 17,
    fontWeight: '700',
  },
  renewButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
  },
  renewButtonText: { color: PINK, fontSize: 12, fontWeight: '900' },

  /* Section card */
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 16 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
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
    backgroundColor: PINK_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 14, fontWeight: '900', color: TEXT_DARK },
  description: {
    fontSize: 13.5,
    lineHeight: 20,
    color: TEXT_DARK,
    fontWeight: '600',
  },
  // Muted italic when the business hasn't filled in a description yet.
  descriptionEmpty: {
    color: '#9CA3AF',
    fontStyle: 'italic',
    fontWeight: '500',
  },

  /* Two-column */
  twoCol: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    // 'stretch' on web so the RIGHT column (Contact) grows to match
    // the LEFT column's combined height (Business details + Account
    // status). The Contact section inside the right column is given
    // `flex:1` (see contactSectionStretch) so it actually expands to
    // fill the stretched column instead of leaving a gap below.
    alignItems: isWeb ? 'stretch' : 'flex-start',
  },
  twoColStacked: { flexDirection: 'column' },
  half: { flexBasis: '49%', flexGrow: 1, minWidth: 320, gap: 12 },
  full: { width: '100%', gap: 12 },

  /* ── Location split ────────────────────────────────────────────
     Two-up row inside the Location section: 4 stacked fields on
     the left, map on the right, parallel to each other. Stacks on
     a narrow viewport so each half claims full width. */
  locationSplit: {
    flexDirection: 'row',
    gap: 14,
    alignItems: 'stretch',
  },
  locationSplitStacked: {
    flexDirection: 'column',
  },
  locationFields: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 220,
  },
  // Map wrapper — flex:1 + alignSelf:stretch so the map's height
  // tracks the field column on its left, putting the two halves
  // exactly side-by-side.
  locationMapWrap: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 220,
    alignSelf: 'stretch',
  },

  /* Chips */
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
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
    color: TEXT_MUTED,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  fieldValue: { fontSize: 13, fontWeight: '800', color: TEXT_DARK },
  fieldValueEmpty: { color: '#C2C5D1', fontWeight: '700' },

  /* Map */
  mapBox: {
    width: '100%',
    // The map now sets its own pixel height (BusinessMapView's
    // `height` prop, default 200), so the wrapper just needs to give
    // it the right chrome — rounded corners, border, soft background
    // for the load state. Removed the previous `flex:1` + minHeight
    // dance, which on mobile fed an unbounded height down to
    // react-native-maps and made the entire profile page collapse
    // beneath the map.
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#F1F1F6',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  // Right-column Contact stretch — flex:1 fills the leftover vertical
  // space inside the half-width column when twoCol has
  // alignItems:'stretch' on web, so the Contact card lines up at the
  // bottom with Account status across the row.
  contactSectionStretch: {
    flex: 1,
  },
  // Empty-state when no coordinates are set yet — keeps the map slot
  // visible so the page layout doesn't shift after Edit Profile is used.
  // Same fixed pixel height as the live map (BusinessMapView's
  // default height) so the empty-state and the loaded-state cards are
  // visually interchangeable.
  mapPlaceholder: {
    height: 200,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 18,
    backgroundColor: PINK_LIGHT,
  },
  mapPlaceholderTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: TEXT_DARK,
  },
  mapPlaceholderSub: {
    fontSize: 11.5,
    color: TEXT_MUTED,
    fontWeight: '600',
    textAlign: 'center',
    maxWidth: 260,
    lineHeight: 16,
  },

  /* Contact link row */
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    marginTop: 4,
  },
  linkIcon: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: { flex: 1, fontSize: 13, fontWeight: '800', color: TEXT_DARK },
  linkUnderline: { color: PINK, textDecorationLine: 'underline' },

  /* Reviews */
  reviewCard: {
    backgroundColor: '#FAFAFD',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  reviewTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  reviewDate: { fontSize: 10, color: '#9CA3AF', fontWeight: '700' },
  reviewText: {
    fontSize: 12,
    lineHeight: 17,
    color: TEXT_DARK,
    fontWeight: '600',
    marginBottom: 6,
  },
  reviewMeta: { fontSize: 10, color: TEXT_MUTED, fontWeight: '700' },

  /* Completed jobs */
  completedCard: {
    backgroundColor: '#FAFAFD',
    borderRadius: 12,
    padding: 11,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  completedTitle: {
    fontSize: 12.5,
    fontWeight: '900',
    color: TEXT_DARK,
    marginBottom: 2,
  },
  completedSub: { fontSize: 11, color: TEXT_MUTED, fontWeight: '700' },
  completedDate: { fontSize: 10, color: '#9CA3AF', marginTop: 3 },

  /* Workers */
  workerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  workerCard: {
    flexBasis: isWeb ? 140 : '47%',
    flexGrow: isWeb ? 0 : 1,
    backgroundColor: '#FAFAFD',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
    alignItems: 'center',
    gap: 6,
  },
  workerAvatar: {
    width: 48,
    height: 48,
    borderRadius: 16,
  },
  workerAvatarFallback: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workerAvatarText: { color: PINK, fontWeight: '900', fontSize: 14 },
  workerName: {
    fontSize: 11,
    color: TEXT_DARK,
    fontWeight: '800',
    textAlign: 'center',
  },

  /* ── Action toolbar (compact pill row) ── */
  actionsToolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 12,
    flexGrow: 1,
    flexBasis: 'auto',
    justifyContent: 'center',
  },
  actionPillPrimary: { backgroundColor: PINK },
  actionPillPrimaryText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  actionPillOutline: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: PINK,
  },
  actionPillOutlineText: { color: PINK, fontSize: 12, fontWeight: '900' },
  actionPillDanger: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#DC2626',
  },
  actionPillDangerText: { color: '#DC2626', fontSize: 12, fontWeight: '900' },

  pressed: { opacity: 0.88, transform: [{ scale: 0.99 }] },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    backgroundColor: '#FFF7FB',
  },
  centerText: { marginTop: 8, fontSize: 12, color: TEXT_MUTED },
  errorText: { fontSize: 13, color: '#DC2626' },
});
