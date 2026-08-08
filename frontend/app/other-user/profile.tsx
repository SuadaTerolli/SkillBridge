import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    Linking,
    Platform,
    Pressable,
    SafeAreaView,
    ScrollView,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
} from 'react-native';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { signOutAndGo, supabase } from '@/lib/supabase';
import MediaViewer, { MediaKind, downloadMedia } from '@/components/MediaViewer';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const TEXT_DARK = '#100525';
const TEXT_MUTED = '#6B7280';

type Skill = {
  id: number;
  name: string;
  proficiency?: string | null;
};

type WorkExperience = {
  id: string;
  title: string;
  companyName: string;
  startDate: string | null;
  endDate: string | null;
  durationText?: string | null;
};

type OtherUserProfile = {
  id: string;
  email: string;
  authProvider: string | null;
  firstName: string;
  lastName: string;
  phone: string | null;
  avatarUrl: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  city: string | null;
  country: string | null;
  address: string | null;
  postalCode: string | null;
  bio: string | null;
  occupation: string;
  workExperienceYears: number | null;
  cvUrl: string | null;
  cvUpdatedAt?: string | null;
  /** Bookkeeping fields returned by the owning view (OtherUserResponse). */
  isActive?: boolean | null;
  lastLoginAt?: string | null;
  createdAt?: string | null;
  averageStars?: number | null;
  reviewCount?: number | null;
  skills?: Skill[];
  workExperiences?: WorkExperience[];
};

/** Slim review row used by the Reviews section below. Same shape as
 *  the student profile uses so the component can be lifted later. */
type OuReview = {
  id: string;
  stars: number;
  comment?: string | null;
  reviewerType?: string | null;
  reviewerName?: string | null;
  reviewerLogoUrl?: string | null;
  createdAt?: string | null;
};

/** Slim job-application row — used only to surface completed jobs. */
type OuApplication = {
  id: string;
  jobId: string;
  jobTitle: string;
  businessName: string;
  status: string;
  jobStatus?: string | null;
};

export default function OtherUserProfileScreen() {
  const [profile, setProfile] = useState<OtherUserProfile | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [workExperiences, setWorkExperiences] = useState<WorkExperience[]>([]);
  // Reviews + completed jobs — mirroring the student profile so the
  // worker can see who's left them a star rating and which jobs they
  // already wrapped up. Same endpoints as the business-side worker
  // profile, just keyed to the other_user role.
  const [reviews, setReviews] = useState<OuReview[]>([]);
  const [completedApps, setCompletedApps] = useState<OuApplication[]>([]);
  const [loading, setLoading] = useState(true);
  // In-app media viewer state (avatar + CV).
  const [viewer, setViewer] = useState<{
    visible: boolean;
    url: string | null;
    kind: MediaKind;
    title?: string;
    downloadName?: string;
  }>({ visible: false, url: null, kind: 'avatar' });
  const closeViewer = () => setViewer((v) => ({ ...v, visible: false }));
  const [error, setError] = useState('');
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

  const getToken = async () => getAccessToken();

  /**
   * Trigger a job-history PDF download. Ported from student/profile —
   * /api/users/me/history/pdf is role-agnostic so it works the same
   * here. On web we synthesise an <a> with a blob URL; on native we
   * base64-encode the blob into a data: URL and hand it to
   * downloadMedia which opens an in-app browser tab with native
   * Save/Share controls.
   */
  const downloadPdf = async () => {
    const token = await getToken();
    if (!token) {
      router.push('/auth/sign-in');
      return;
    }
    try {
      const response = await fetch(`${API_URL}/api/users/me/history/pdf`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        if (isWeb) alert('Could not download PDF.');
        return;
      }
      if (isWeb && typeof window !== 'undefined') {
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
    } catch {
      if (isWeb) alert('Could not download PDF.');
    }
  };

  const loadProfile = async () => {
    try {
      setLoading(true);
      setError('');
      const token = await getToken();
      if (!token) {
        setError('Please sign in to see your profile.');
        return;
      }
      const headers = { Authorization: `Bearer ${token}` };

      const profileResponse = await fetch(`${API_URL}/api/other-users/me`, {
        headers,
      });
      if (!profileResponse.ok) {
        let detail = `HTTP ${profileResponse.status}`;
        try {
          const body = await profileResponse.text();
          if (body) {
            try {
              const parsed = JSON.parse(body);
              detail = parsed.message || parsed.error || body;
            } catch {
              detail = body;
            }
          }
        } catch { /* ignore */ }
        throw new Error(detail);
      }

      const profileData: OtherUserProfile = await profileResponse.json();
      setProfile(profileData);
      setWorkExperiences(profileData.workExperiences || []);

      try {
        const skillsResponse = await fetch(
          `${API_URL}/api/other-users/me/skills`,
          { headers },
        );
        if (skillsResponse.ok) {
          setSkills(await skillsResponse.json());
        } else {
          setSkills(profileData.skills || []);
        }
      } catch {
        setSkills(profileData.skills || []);
      }

      // Reviews left FOR this user (by any business). Backend treats
      // the role suffix as the lowercased UserType.
      try {
        const reviewsResponse = await fetch(
          `${API_URL}/api/reviews/user/other_user/${profileData.id}`,
          { headers },
        );
        if (reviewsResponse.ok) {
          const data = await reviewsResponse.json();
          setReviews(Array.isArray(data) ? data : []);
        }
      } catch { /* leave list empty */ }

      // Filter the user's own applications down to ones tied to a
      // completed job — that's the "Completed jobs" surface on the
      // profile. Same endpoint the my-applications page uses.
      try {
        const applicationsResponse = await fetch(
          `${API_URL}/api/jobs/my-applications`,
          { headers },
        );
        if (applicationsResponse.ok) {
          const data: OuApplication[] = await applicationsResponse.json();
          setCompletedApps(
            (Array.isArray(data) ? data : []).filter(
              (a) =>
                a.status === 'ACCEPTED' && a.jobStatus === 'COMPLETED',
            ),
          );
        }
      } catch { /* leave list empty */ }
    } catch (err: any) {
      setError(
        err?.message
          ? `Could not load profile: ${err.message}`
          : 'Could not load profile.',
      );
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={PINK} />
          <Text style={styles.centerText}>Loading profile…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error || !profile) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text style={styles.errorText}>{error || 'Profile not found.'}</Text>
          <Pressable style={styles.retryButton} onPress={loadProfile}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const fullName = `${profile.firstName} ${profile.lastName}`.trim();

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
      >
        <View style={styles.page}>
          {/* TOP ROW — role chip only. No back arrow on this top-level
              page: the sidebar (web) and bottom nav (mobile) handle
              navigation, so the arrow was redundant. Matches the
              student / business profiles. */}
          <View style={styles.topRow}>
            <View style={styles.headerChip}>
              <Ionicons name="person-outline" size={12} color={PINK} />
              <Text style={styles.headerChipText}>Your profile</Text>
            </View>
          </View>

          {/* GOLDEN SUBSCRIPTION-VALIDITY LINE — same family as the
              student profile's "free account valid until …" notice.
              One-line gold pill at the top showing the paid plan's
              end date with the hour, plus a Renew button when the
              user enters the 7-day renewal window (or after the plan
              has actually lapsed, when the pill flips to red). When
              the subscription is healthy and not near expiry the
              actions row is hidden — it's purely informational. */}
          {(() => {
            const expiry = formatSubscriptionExpiry(subscriptionEndedAt, subscriptionEnded);
            // When the user has no active subscription record at all
            // we skip the line — the page has nothing concrete to
            // show, and the welcome screen + /choose-plan already
            // cover the "you need to subscribe" call-to-action.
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
                      <Text style={styles.validityLineBold}>Paid plan until </Text>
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
                        pressed && styles.pressed,
                      ]}
                      onPress={() =>
                        router.push({
                          pathname: '/choose-plan',
                          params: { type: 'user' },
                        })
                      }
                      accessibilityLabel="Renew subscription"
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
                  <Image
                    source={{ uri: profile.avatarUrl }}
                    style={styles.avatar}
                  />
                  <View style={styles.avatarBadge} pointerEvents="none">
                    <Ionicons name="expand-outline" size={10} color="#FFFFFF" />
                  </View>
                </Pressable>
              ) : (
                <View style={styles.avatarFallback}>
                  <Ionicons name="person-outline" size={32} color={PINK} />
                </View>
              )}
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.heroName} numberOfLines={2}>
                  {fullName}
                </Text>
                {profile.occupation ? (
                  <View style={styles.heroLine}>
                    <Ionicons
                      name="briefcase-outline"
                      size={13}
                      color={TEXT_MUTED}
                    />
                    <Text style={styles.heroLineText} numberOfLines={1}>
                      {profile.occupation}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.chipRow}>
                  {profile.workExperienceYears ? (
                    <View style={styles.expChip}>
                      <Ionicons name="time-outline" size={11} color={PINK} />
                      <Text style={styles.expChipText}>
                        {profile.workExperienceYears} years experience
                      </Text>
                    </View>
                  ) : null}
                  {/* Clickable rating pill — mirrors the student
                      profile. Tapping opens the dedicated
                      /reviews/other_user/{id} page with the same
                      tabbed (Received / I gave) view. */}
                  <Pressable
                    style={({ pressed }) => [
                      styles.ratingPill,
                      pressed && styles.pressed,
                    ]}
                    onPress={() =>
                      router.push(`/reviews/other_user/${profile.id}` as any)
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
                    <Ionicons name="chevron-forward" size={12} color={PINK} />
                  </Pressable>
                </View>
              </View>
            </View>
          </View>

          {/* The old red "Subscription expired" banner is gone — the
              golden validity line at the top of the page already
              covers the expired case (it flips to red copy + still
              surfaces the Renew action). One row instead of two,
              same pattern the student profile uses for the "free
              year" notice. */}

          {/* BIO — always rendered for layout consistency. */}
          <Section icon="document-text-outline" title="About me">
            <Text
              style={[
                styles.description,
                !profile.bio && styles.descriptionEmpty,
              ]}
            >
              {profile.bio || 'No bio added yet.'}
            </Text>
          </Section>

          {/* TWO-COLUMN ROW */}
          <View style={[styles.twoCol, !twoColumn && styles.twoColStacked]}>
            <View style={twoColumn ? styles.half : styles.full}>
              <Section icon="person-outline" title="Identity">
                <ChipGrid>
                  <Chip label="Email" value={profile.email} full />
                  <Chip label="Phone" value={profile.phone} />
                  <Chip
                    label="Date of Birth"
                    value={formatDate(profile.dateOfBirth)}
                  />
                  <Chip label="Gender" value={formatGender(profile.gender)} />
                  <Chip
                    label="Sign-in via"
                    value={formatAuthProvider(profile.authProvider)}
                  />
                </ChipGrid>
              </Section>

              {/* grow={twoColumn} — only stretch on web's 2-column
                  layout; on mobile we stack and the natural height is
                  what we want. */}
              <Section icon="location-outline" title="Location" grow={twoColumn}>
                <ChipGrid>
                  <Chip label="Country" value={profile.country} />
                  <Chip label="City" value={profile.city} />
                  <Chip label="Postal Code" value={profile.postalCode} />
                  <Chip label="Address" value={profile.address} full />
                </ChipGrid>
              </Section>
            </View>

            <View style={twoColumn ? styles.half : styles.full}>
              <Section icon="briefcase-outline" title="Work">
                <ChipGrid>
                  <Chip label="Occupation" value={profile.occupation} full />
                  <Chip
                    label="Experience"
                    value={
                      profile.workExperienceYears
                        ? `${profile.workExperienceYears} years`
                        : null
                    }
                  />
                </ChipGrid>
              </Section>

              {/* Documents — CV always shown so the slot is consistent.
                  Tapping opens the in-app PDF viewer with a download
                  button. Empty tile reads "Not provided". */}
              <Section icon="document-attach-outline" title="Documents">
                <View style={styles.docTilesRow}>
                  <DocTile
                    label="CV"
                    icon="document-text-outline"
                    url={profile.cvUrl}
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

              {/* Account status pulled INTO the right column so the
                  shorter Work + Documents stack doesn't leave a big
                  empty space on the right while Identity + Location
                  fill the left. Three sections on each side now
                  balance the column heights on both web and mobile. */}
              <Section icon="shield-checkmark-outline" title="Account status" grow={twoColumn}>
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
                    label="Member since"
                    value={formatDate(profile.createdAt)}
                  />
                  <Chip
                    label="Last login"
                    value={formatDate(profile.lastLoginAt)}
                  />
                  <Chip
                    label="Reviews"
                    value={`${profile.reviewCount || 0}`}
                  />
                </ChipGrid>
              </Section>
            </View>
          </View>

          {/* WORK EXPERIENCE */}
          <Section icon="time-outline" title="Work experience">
            {workExperiences.length > 0 ? (
              <View style={{ gap: 10 }}>
                {workExperiences.map((item) => (
                  <View key={item.id} style={styles.experienceCard}>
                    <View style={styles.experienceIcon}>
                      <Ionicons
                        name="briefcase-outline"
                        size={14}
                        color={PINK}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.experienceTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.experienceCompany} numberOfLines={1}>
                        {item.companyName}
                      </Text>
                      <Text style={styles.experienceMeta}>
                        {formatExperiencePeriod(item)}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            ) : profile.workExperienceYears ? (
              <Text style={styles.emptyText}>
                {profile.workExperienceYears} years of experience overall.
              </Text>
            ) : (
              <Text style={styles.emptyText}>
                No work experience added yet.
              </Text>
            )}
          </Section>

          {/* SKILLS */}
          <Section icon="ribbon-outline" title="Skills">
            {skills.length > 0 ? (
              <View style={styles.skillsWrap}>
                {skills.map((skill) => (
                  <View key={skill.id} style={styles.skillBadge}>
                    <Text style={styles.skillText}>
                      {skill.name}
                      {skill.proficiency ? ` · ${skill.proficiency}` : ''}
                    </Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.emptyText}>No skills added yet.</Text>
            )}
          </Section>

          {/* REVIEWS — the inline preview at the bottom of the profile
              was removed at the user's request. Reviews are still
              reachable via the rating pill in the hero (which navigates
              to /reviews/other_user/{id}), so nothing is hidden,
              just deduplicated. */}

          {/* COMPLETED JOBS — accepted applications whose underlying
              job is COMPLETED. Helps the user keep their history at a
              glance. */}
          {completedApps.length > 0 ? (
            <Section
              icon="briefcase-outline"
              title={`Completed jobs (${completedApps.length})`}
            >
              <View style={{ gap: 8 }}>
                {completedApps.map((j) => (
                  <View key={j.id} style={styles.completedCard}>
                    <Text style={styles.completedTitle} numberOfLines={1}>
                      {j.jobTitle}
                    </Text>
                    <Text style={styles.completedSubtitle} numberOfLines={1}>
                      {j.businessName}
                    </Text>
                  </View>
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
              onPress={() => router.push('/other-user/edit-profile')}
            >
              <Ionicons name="create-outline" size={14} color="#FFFFFF" />
              <Text style={styles.actionPillPrimaryText}>Edit profile</Text>
            </Pressable>

            {/* Job history PDF — ported from student/profile. The
                /api/users/me/history/pdf endpoint is role-agnostic so
                this gives the other-user the same one-tap export of
                their completed jobs that students already had. */}
            <Pressable
              style={({ pressed }) => [
                styles.actionPill,
                styles.actionPillOutline,
                pressed && styles.pressed,
              ]}
              onPress={downloadPdf}
            >
              <Ionicons name="download-outline" size={14} color={PINK} />
              <Text style={styles.actionPillOutlineText}>Job history PDF</Text>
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
      </ScrollView>

      <MediaViewer
        visible={viewer.visible}
        url={viewer.url}
        kind={viewer.kind}
        title={viewer.title}
        downloadName={viewer.downloadName}
        onClose={closeViewer}
      />
    </SafeAreaView>
  );
}

/* ─── Components ─── */

/** Document tile that renders pink-filled (with chevron) when present
 *  and a muted "Not provided" pill when the URL is empty. Tapping calls
 *  onOpen so the parent screen can pop an in-app MediaViewer. */
function DocTile({
  label,
  icon,
  url,
  onOpen,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  url: string | null;
  onOpen?: (url: string) => void;
}) {
  if (url) {
    return (
      <Pressable
        style={({ pressed }) => [
          styles.docTile,
          styles.docTileActive,
          pressed && styles.pressed,
        ]}
        onPress={() => (onOpen ? onOpen(url) : Linking.openURL(url))}
        accessibilityLabel={`Open ${label}`}
      >
        <View style={styles.docTileIconActive}>
          <Ionicons name={icon} size={16} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={styles.docTileLabelActive}>{label}</Text>
          <Text style={styles.docTileSubActive} numberOfLines={1}>
            Tap to open
          </Text>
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

function Section({
  icon,
  title,
  children,
  grow,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  children: React.ReactNode;
  /** When true, the section stretches to fill the remaining vertical
   *  space in its column. Used on the LAST section of each half-column
   *  in the two-column layout so the shorter column doesn't leave an
   *  empty gap at the bottom — both halves end at the same line. */
  grow?: boolean;
}) {
  return (
    <View style={[styles.section, grow && { flex: 1 }]}>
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
  // Always render the slot. Empty values show a muted dash so the layout
  // stays predictable across users with different amounts of info filled.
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

function formatDate(date?: string | null) {
  if (!date) return null;
  return new Date(date).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatGender(g: string | null): string | null {
  if (!g) return null;
  return g
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Map the backend auth-provider value to a human label. */
function formatAuthProvider(raw?: string | null): string | null {
  if (!raw) return null;
  if (raw === 'email') return 'Email & password';
  if (raw === 'google') return 'Google';
  return raw;
}

function formatExperiencePeriod(item: WorkExperience): string {
  if (item.durationText) return item.durationText;
  const start = item.startDate
    ? new Date(item.startDate).toLocaleDateString('en-US', {
        month: 'short',
        year: 'numeric',
      })
    : '?';
  const end = item.endDate
    ? new Date(item.endDate).toLocaleDateString('en-US', {
        month: 'short',
        year: 'numeric',
      })
    : 'Present';
  return `${start} — ${end}`;
}

/**
 * Render exactly 5 star icons reflecting `value`. Half-star granularity:
 * 4.4 renders 4 full + 1 half. Used in the hero rating pill and the
 * reviews preview row so the visual matches the student profile.
 */
function Stars({ value, size = 12 }: { value: number; size?: number }) {
  const full = Math.floor(value);
  const half = value - full >= 0.5;
  return (
    <View style={{ flexDirection: 'row', gap: 1 }}>
      {Array.from({ length: 5 }).map((_, i) => {
        const name: keyof typeof Ionicons.glyphMap =
          i < full ? 'star' : i === full && half ? 'star-half' : 'star-outline';
        return <Ionicons key={i} name={name} size={size} color="#F2B100" />;
      })}
    </View>
  );
}

/**
 * Subscription-expiry helper — mirrors the student profile's
 * `formatExpiresIn`. Returns:
 *   • text/detail — human-readable form of the end date (with hour).
 *   • past        — true once the period end has passed.
 *   • pending     — true when there's no subscription at all.
 *   • withinDays  — whole days until expiry (negative if past).
 *
 * Treats `subscriptionEnded` as authoritative even when the timestamp
 * is missing — that way the golden line can flip to red copy as soon
 * as the backend reports a non-ACTIVE plan, regardless of dates.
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
    text: past ? 'Subscription expired' : 'Paid plan active until',
    detail,
    past,
    pending: false,
    withinDays,
  };
}

/* ─── Styles ─── */

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFF7FB' },
  scroll: { paddingBottom: 100 },
  page: {
    width: '100%',
    maxWidth: 1100,
    alignSelf: 'center',
    paddingHorizontal: isWeb ? 28 : 14,
    paddingTop: 14,
    gap: 12,
  },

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

  /* ── Golden subscription-validity line ──
     Same family + colour stack as the student profile's
     "free account valid until …" notice. Sits right under the
     role chip. Flips to a red palette once the plan has lapsed
     (and stays informational the rest of the time). */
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

  /* ── Clickable rating pill (hero) ──
     Sits next to the experience chip in the hero row. Tapping opens
     /reviews/other_user/{id} — same pattern as the student hero. */
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFF8EA',
    borderWidth: 1,
    borderColor: '#FCE6B0',
  },
  ratingText: { fontSize: 11, color: TEXT_DARK, fontWeight: '900' },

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
  heroName: { fontSize: isWeb ? 22 : 19, fontWeight: '900', color: TEXT_DARK },
  heroLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  heroLineText: { fontSize: 12, color: TEXT_MUTED, fontWeight: '700' },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  expChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  expChipText: { color: PINK, fontSize: 11, fontWeight: '900' },
  expiredChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#DC2626',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  expiredChipText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },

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
  expiredTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#FFFFFF',
    marginBottom: 2,
  },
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
  descriptionEmpty: {
    color: '#9CA3AF',
    fontStyle: 'italic',
    fontWeight: '500',
  },

  twoCol: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    // stretch so both half-columns end up the same height. The LAST
    // Section in each half is rendered with grow={true} so it absorbs
    // the leftover vertical space — that's what closes the gap below
    // the shorter column.
    alignItems: 'stretch',
  },
  twoColStacked: { flexDirection: 'column' },
  half: {
    flexBasis: '49%',
    flexGrow: 1,
    minWidth: 320,
    gap: 12,
    // Explicit flex column so the grow={true} Section inside has a
    // known direction to grow along.
    flexDirection: 'column',
  },
  full: { width: '100%', gap: 12 },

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

  /* ── Document tiles (consistent with student profile) ── */
  docTilesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  // CV tile pairs two-up with siblings if present. Dropped the 200-px
  // minWidth → 140 so two tiles fit on a 360-px phone instead of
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
  docTileActive: { backgroundColor: PINK },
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
    color: TEXT_DARK,
    textTransform: 'uppercase', letterSpacing: 0.4,
  },
  docTileLabelActive: {
    fontSize: 11.5, fontWeight: '900',
    color: '#FFFFFF',
    textTransform: 'uppercase', letterSpacing: 0.4,
  },
  docTileSubActive: { fontSize: 11, color: 'rgba(255,255,255,0.85)', fontWeight: '700' },
  docTileSubEmpty: { fontSize: 11, color: '#9CA3AF', fontWeight: '700' },

  experienceCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 10,
    backgroundColor: '#FAFAFD',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  experienceIcon: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: PINK_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  experienceTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: TEXT_DARK,
  },
  experienceCompany: { fontSize: 12, color: PINK, fontWeight: '800' },
  experienceMeta: { fontSize: 11, color: TEXT_MUTED, fontWeight: '700', marginTop: 2 },

  skillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  skillBadge: {
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  skillText: { fontSize: 11, color: PINK, fontWeight: '900' },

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
  // Pink-outlined variant used by the "Job history PDF" action pill —
  // matches the student profile so the three pills (Edit / PDF / Sign
  // out) read as the same family across roles.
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

  emptyText: {
    fontSize: 12,
    color: TEXT_MUTED,
    fontWeight: '600',
    fontStyle: 'italic',
    padding: 4,
  },

  // ── Reviews + completed-jobs cards (mirror student profile) ──
  reviewCard: {
    backgroundColor: '#FAFAFD',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  reviewTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  reviewStars: {
    color: '#1f2937',
    fontWeight: '900',
    fontSize: 12.5,
  },
  reviewerName: {
    flex: 1,
    color: '#100525',
    fontSize: 12.5,
    fontWeight: '700',
  },
  reviewComment: {
    color: '#374151',
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '500',
  },
  completedCard: {
    backgroundColor: '#FAFAFD',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  completedTitle: {
    color: '#100525',
    fontSize: 13,
    fontWeight: '900',
  },
  completedSubtitle: {
    color: TEXT_MUTED,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  centerText: { marginTop: 8, fontSize: 12, color: TEXT_MUTED },
  errorText: {
    fontSize: 13,
    color: '#DC2626',
    textAlign: 'center',
    marginBottom: 12,
  },
  retryButton: {
    backgroundColor: PINK,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 9,
  },
  retryText: { color: '#FFFFFF', fontWeight: '900', fontSize: 12 },
});
