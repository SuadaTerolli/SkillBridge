import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    Linking,
    Modal,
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

type StudentProfile = {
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
  universityName: string | null;
  studentCardUrl: string | null;
  fieldOfStudy: string | null;
  degreeLevel: string | null;
  enrollmentYear: number | null;
  graduationYear: number | null;
  cvUrl: string | null;
  approvalStatus: string | null;
  approvedAt: string | null;
  accountExpiresAt: string | null;
  isExpired: boolean | null;
  isActive: boolean | null;
  lastLoginAt: string | null;
  createdAt: string | null;
  averageStars: number | null;
  reviewCount: number;
};

type Skill = { id: number; name: string };

type Review = {
  id: string;
  reviewerName: string;
  jobTitle: string;
  stars: number;
  comment: string | null;
  createdAt: string;
};

type Application = {
  id: string;
  jobId: string;
  jobTitle: string;
  businessName: string;
  status: string;
  respondedAt: string | null;
};

export default function StudentProfileScreen() {
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // In-app media viewer state. Opening a photo / student card / CV pops
  // a Modal instead of bouncing out to the system browser, so the user
  // stays inside the app and the asset is shown larger than the inline
  // thumbnail.
  const [viewer, setViewer] = useState<{
    visible: boolean;
    url: string | null;
    kind: MediaKind;
    title?: string;
    downloadName?: string;
  }>({ visible: false, url: null, kind: 'avatar' });

  const closeViewer = () => setViewer((v) => ({ ...v, visible: false }));

  // Account-renewal preview modal. Shown when the student taps the
  // "Preview the renewal form" button on the bottom of their own profile.
  //
  // The fields inside the modal mirror what the real renewal request
  // will eventually post to the backend:
  //   • student card photo (re-uploaded)
  //   • degree level
  //   • enrollment year
  //   • graduation year
  // Once that backend endpoint exists, the popup turns into a real
  // submission: it should write a pending_renewal row that the admin
  // approves (and is allowed to overwrite the graduation year before
  // approving). On approval the student account's accountExpiresAt is
  // pushed out and the student is emailed. For now the inputs are
  // disabled and the popup just teaches the procedure.
  const [renewalOpen, setRenewalOpen] = useState(false);

  const { width } = useWindowDimensions();

  // Two-column on a roomy viewport; single-column on phone or narrow web.
  const twoColumn = width >= 820;

  useEffect(() => {
    loadProfile();
  }, []);

  const getToken = async () => getAccessToken();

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

      const profileResponse = await fetch(`${API_URL}/api/students/me`, { headers });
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

      const profileData: StudentProfile = await profileResponse.json();
      setProfile(profileData);

      // Best-effort secondary fetches.
      try {
        const skillsResponse = await fetch(`${API_URL}/api/students/me/skills`, { headers });
        if (skillsResponse.ok) setSkills(await skillsResponse.json());
      } catch { /* ignore */ }

      try {
        const reviewsResponse = await fetch(
          `${API_URL}/api/reviews/user/student/${profileData.id}`,
          { headers },
        );
        if (reviewsResponse.ok) setReviews(await reviewsResponse.json());
      } catch { /* ignore */ }

      try {
        const applicationsResponse = await fetch(
          `${API_URL}/api/jobs/my-applications`,
          { headers },
        );
        if (applicationsResponse.ok) setApplications(await applicationsResponse.json());
      } catch { /* ignore */ }
    } catch (err: any) {
      setError(err?.message
        ? `Could not load profile: ${err.message}`
        : 'Could not load profile. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  /** Fetches the job-history PDF and lets the user save it. Works on
   *  both web (blob → download anchor) and native (in-app browser via
   *  WebBrowser.openBrowserAsync — user can preview, save, or share).
   *
   *  We fetch with Authorization first, then either:
   *    • web: turn the blob into an objectURL and synthesise an <a>
   *    • native: WebBrowser.openBrowserAsync — but that doesn't pass
   *      auth headers, so we instead fetch the blob, persist it to a
   *      data:application/pdf URL, and let the user save / share from
   *      the in-app browser. */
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
      // Native: read the blob, base64-encode it, and open the resulting
      // data: URL in an in-app browser tab — the platform's PDF viewer
      // takes over with native save / share controls.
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

  const completedJobs = applications.filter((app) => app.status === 'ACCEPTED');
  const fullName = `${profile.firstName} ${profile.lastName}`.trim();

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
      >
        <View style={styles.page}>
          {/* TOP ROW — role chip only. No back arrow on this top-level
              page on any platform — sidebar (web) and bottom nav
              (mobile) handle navigation. Matches the business profile. */}
          <View style={styles.topRow}>
            <View style={styles.headerChip}>
              <Ionicons name="school-outline" size={12} color={PINK} />
              <Text style={styles.headerChipText}>Student profile</Text>
            </View>
          </View>

          {/* GOLDEN VALIDITY LINE — always visible at the top of the
              student's own profile. Replaces the older popup/button
              flow with one slim, structured info row:
                "Free student account valid until <date, hour:min>"
              Inside the last 7 days it ALSO renders two compact
              actions: Reapply (opens the renewal popup) and Pay (to
              upgrade to a paid Other-User account). Outside that
              window the row is purely informational — nothing to act
              on yet. */}
          {(() => {
            const expiry = formatExpiresIn(profile.accountExpiresAt);
            // The line is ALWAYS visible on the student's own profile
            // now — even when no end date is set yet (PENDING admin
            // approval, brand-new sign-up) — because the user wants
            // to see the renewal info up front instead of having it
            // appear out of nowhere a year later. Copy varies by
            // state:
            //   • pending  → "Free acc — end date set once admin
            //                 approves you."
            //   • active   → "Free acc ends on <date>. Continue
            //                 studies? Renew. Done? Pay for an
            //                 Other-User account."
            //   • last 7 d → same, plus the Renew + Pay action pills
            //                inline.
            //   • past     → "Free acc expired on <date>." with the
            //                same actions in red.
            const inWindow = expiry.pending
              ? false
              : (expiry.past || expiry.withinDays <= 7);
            return (
              <View style={[
                styles.validityLine,
                expiry.past && styles.validityLinePast,
              ]}>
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
                  /* No numberOfLines cap — the copy is multi-sentence
                     and on a narrow phone width the longer pending /
                     active variants need 4-6 lines to render fully.
                     Previously capped at 3 which clipped the tail of
                     the sentence on mobile. */
                >
                  {expiry.pending ? (
                    <Text>
                      <Text style={styles.validityLineBold}>Free student account.</Text>
                      <Text style={styles.validityLineHint}>
                        {' '}Your end date will show here once an admin approves you. When the year is nearly up, you'll be able to renew (if still studying) or upgrade to an Other-User account.
                      </Text>
                    </Text>
                  ) : expiry.past ? (
                    <Text style={styles.validityLineBold}>
                      Free acc expired
                      {expiry.detail ? (
                        <Text style={styles.validityLineDate}> on {expiry.detail}</Text>
                      ) : null}
                      .
                    </Text>
                  ) : (
                    <Text>
                      <Text style={styles.validityLineBold}>Free acc ends on </Text>
                      <Text style={styles.validityLineDate}>{expiry.detail}</Text>
                      <Text style={styles.validityLineHint}>
                        . Continue studying? Renew with a fresh student card. Graduated? Pay to switch to an Other-User account.
                      </Text>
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
                      onPress={() => setRenewalOpen(true)}
                      accessibilityLabel="Renew with student card"
                    >
                      <Ionicons name="refresh" size={11} color="#FFFFFF" />
                      <Text style={styles.validityLineBtnText}>Renew</Text>
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [
                        styles.validityLineBtn,
                        styles.validityLineBtnPay,
                        pressed && styles.pressed,
                      ]}
                      onPress={() =>
                        router.push({
                          pathname: '/choose-plan',
                          params: { type: 'user' },
                        } as any)
                      }
                      accessibilityLabel="Pay for an Other-User account"
                    >
                      <Ionicons name="card-outline" size={11} color="#A35E00" />
                      <Text style={styles.validityLineBtnTextDark}>Pay</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })()}

          {/* HERO — avatar + name + rating. */}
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
                  <Ionicons name="person-outline" size={32} color={PINK} />
                </View>
              )}
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.heroName} numberOfLines={2}>
                  {fullName}
                </Text>
                {profile.universityName ? (
                  <View style={styles.heroLine}>
                    <Ionicons name="school-outline" size={13} color={TEXT_MUTED} />
                    <Text style={styles.heroLineText} numberOfLines={1}>
                      {profile.universityName}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.chipRow}>
                  {profile.studentCardUrl ? (
                    <View style={styles.verifiedChip}>
                      <Ionicons name="shield-checkmark" size={11} color="#FFFFFF" />
                      <Text style={styles.verifiedChipText}>Verified</Text>
                    </View>
                  ) : null}
                  <Pressable
                    style={({ pressed }) => [
                      styles.ratingPill,
                      pressed && styles.pressed,
                    ]}
                    onPress={() =>
                      router.push(`/reviews/student/${profile.id}` as any)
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
                  {profile.isExpired ? (
                    <View style={styles.expiredChip}>
                      <Ionicons name="time-outline" size={11} color="#FFFFFF" />
                      <Text style={styles.expiredChipText}>Expired</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </View>
          </View>

          {/* Old red "Your free year ended" banner is gone — the
              golden validity line at the top already covers the
              expired case (it switches to red copy + still surfaces
              the Reapply / Pay actions). One row instead of two. */}

          {/* BIO — always rendered so the slot is consistent. */}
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

          {/* TWO-COLUMN ROW — Identity + Location on the left, Education
              + Documents on the right. Stacked on phone. Every DB field
              has a chip slot (with muted "—" when empty) so the profile
              looks the same whether or not the student has filled it in. */}
          <View style={[styles.twoCol, !twoColumn && styles.twoColStacked]}>
            <View style={twoColumn ? styles.half : styles.full}>
              <Section icon="person-outline" title="Identity">
                <ChipGrid>
                  <Chip label="Email" value={profile.email} full />
                  <Chip label="Phone" value={profile.phone} />
                  <Chip label="Date of Birth" value={formatDate(profile.dateOfBirth)} />
                  <Chip label="Gender" value={formatText(profile.gender)} />
                  <Chip
                    label="Sign-in via"
                    value={formatAuthProvider(profile.authProvider)}
                  />
                </ChipGrid>
              </Section>

              <Section icon="location-outline" title="Location">
                {/* Country/City on the first row; Postal Code + Address
                    paired on the second so the Location card balances
                    visually with the Documents card on the right
                    column and the chips don't drift to a third lonely
                    row. */}
                <ChipGrid>
                  <Chip label="Country" value={profile.country} />
                  <Chip label="City" value={profile.city} />
                  <Chip label="Postal Code" value={profile.postalCode} />
                  <Chip label="Address" value={profile.address} />
                </ChipGrid>
              </Section>
            </View>

            <View style={twoColumn ? styles.half : styles.full}>
              <Section icon="school-outline" title="Education">
                <ChipGrid>
                  <Chip label="University" value={profile.universityName} full />
                  <Chip label="Field of Study" value={profile.fieldOfStudy} full />
                  <Chip label="Degree" value={formatText(profile.degreeLevel)} />
                  <Chip
                    label="Account Valid Until"
                    value={formatDate(profile.accountExpiresAt)}
                    pink
                  />
                  <Chip
                    label="Enrolled"
                    value={profile.enrollmentYear?.toString()}
                  />
                  <Chip
                    label="Graduating"
                    value={profile.graduationYear?.toString()}
                  />
                </ChipGrid>
              </Section>

              {/* Documents — always rendered so the slots show up consistently.
                  Each tile opens an in-app MediaViewer: image preview for
                  student card, PDF preview / download for CV. The user
                  never bounces out to the system browser. */}
              <Section icon="document-attach-outline" title="Documents">
                <View style={styles.docTilesRow}>
                  <DocTile
                    label="Student Card"
                    icon="card-outline"
                    url={profile.studentCardUrl}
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
            </View>
          </View>

          {/* ACCOUNT STATUS — full DB metadata so the user has visibility
              into approval/activity/account validity at a glance. */}
          <Section icon="shield-checkmark-outline" title="Account status">
            <ChipGrid>
              <Chip
                label="Approval"
                value={formatApproval(profile.approvalStatus)}
              />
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
                label="Approved on"
                value={formatDate(profile.approvedAt)}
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

          {/* SKILLS */}
          <Section icon="ribbon-outline" title="Skills">
            {skills.length > 0 ? (
              <View style={styles.skillsWrap}>
                {skills.map((skill) => (
                  <View key={skill.id} style={styles.skillBadge}>
                    <Text style={styles.skillText}>{skill.name}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <EmptyText text="No skills added yet." />
            )}
          </Section>

          {/* REVIEWS — the inline preview at the bottom of the
              profile was removed at the user's request. Reviews are
              still reachable via the rating pill in the hero (which
              navigates to /reviews/student/{id}), so the data isn't
              hidden, just deduplicated. */}

          {/* COMPLETED JOBS */}
          {completedJobs.length > 0 ? (
            <Section
              icon="briefcase-outline"
              title={`Completed jobs (${completedJobs.length})`}
            >
              <View style={{ gap: 8 }}>
                {completedJobs.map((job) => (
                  <View key={job.id} style={styles.completedCard}>
                    <Text style={styles.completedTitle} numberOfLines={1}>
                      {job.jobTitle}
                    </Text>
                    <Text style={styles.completedSubtitle} numberOfLines={1}>
                      {job.businessName}
                    </Text>
                  </View>
                ))}
              </View>
            </Section>
          ) : null}

          {/* ACTION TOOLBAR — compact horizontal row of icon-led buttons.
              Replaces the older stack of three 46-tall buttons which felt
              heavy on a profile page. On phones the row wraps when needed. */}
          <View style={styles.actionsToolbar}>
            <Pressable
              style={({ pressed }) => [
                styles.actionPill,
                styles.actionPillPrimary,
                pressed && styles.pressed,
              ]}
              onPress={() => router.push('/student/edit-profile')}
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

          {/* The big bottom "Yearly account renewal" card with its
              two-option grid + preview button was retired per the
              user's spec — the same information now lives in the
              golden one-line notice at the top of the page, and the
              renewal modal is only opened from there when the user
              is inside the 7-day renewal window. Keeps the profile
              from ending on a separate marketing-style block. */}
        </View>
      </ScrollView>

      {/* In-app media viewer — overlays the screen when the user taps the
          avatar, student card or CV tile. */}
      <MediaViewer
        visible={viewer.visible}
        url={viewer.url}
        kind={viewer.kind}
        title={viewer.title}
        downloadName={viewer.downloadName}
        onClose={closeViewer}
      />

      {/* RENEWAL PREVIEW MODAL — disabled stub fields. When the backend
          renewal flow lands this becomes the real renewal form:
            POST /api/students/me/renewal with body
              { studentCardUrl, degreeLevel, enrollmentYear, graduationYear }
          which creates a pending_renewal row that an admin reviews from
          /admin/users; the admin may overwrite the graduation year
          before approving; on approval the student account's
          accountExpiresAt is pushed forward and the student is emailed.
       */}
      <Modal
        visible={renewalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setRenewalOpen(false)}
      >
        <View style={styles.renewModalOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setRenewalOpen(false)}
          />
          <View style={styles.renewModalCard}>
            <View style={styles.renewModalHeader}>
              <View style={styles.renewModalIconBox}>
                <Ionicons name="refresh-circle-outline" size={18} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.renewModalTitle}>Renew your account</Text>
                <Text style={styles.renewModalSubtitle}>
                  Preview · not active until your renewal window opens
                </Text>
              </View>
              <Pressable
                onPress={() => setRenewalOpen(false)}
                accessibilityLabel="Close preview"
                style={styles.renewModalClose}
              >
                <Ionicons name="close" size={20} color="#100525" />
              </Pressable>
            </View>

            <View style={styles.renewModalNote}>
              <Ionicons name="information-circle-outline" size={14} color={PINK} />
              <Text style={styles.renewModalNoteText}>
                These fields are read-only right now. When your account is
                close to expiring, this form will reopen as a real
                submission. Once you save, an admin reviews it; they can
                adjust your graduation year before approving, and you'll
                be emailed when the new account validity is set.
              </Text>
            </View>

            <View style={styles.renewField}>
              <Text style={styles.renewFieldLabel}>Student card photo</Text>
              <View style={[styles.renewFieldBox, styles.renewFieldBoxDisabled]}>
                <Ionicons name="card-outline" size={16} color="#9CA3AF" />
                <Text style={styles.renewFieldDisabledText} numberOfLines={1}>
                  Tap will be enabled at renewal time
                </Text>
              </View>
            </View>

            <View style={styles.renewField}>
              <Text style={styles.renewFieldLabel}>Degree level</Text>
              <View style={[styles.renewFieldBox, styles.renewFieldBoxDisabled]}>
                <Ionicons name="school-outline" size={16} color="#9CA3AF" />
                <Text style={styles.renewFieldDisabledText} numberOfLines={1}>
                  Bachelor / Master / PhD — picker shows at renewal time
                </Text>
              </View>
            </View>

            <View style={styles.renewFieldRow}>
              <View style={[styles.renewField, { flex: 1 }]}>
                <Text style={styles.renewFieldLabel}>Enrolment year</Text>
                <View
                  style={[
                    styles.renewFieldBox,
                    styles.renewFieldBoxDisabled,
                  ]}
                >
                  <Text style={styles.renewFieldDisabledText}>e.g. 2024</Text>
                </View>
              </View>
              <View style={[styles.renewField, { flex: 1 }]}>
                <Text style={styles.renewFieldLabel}>Graduation year</Text>
                <View
                  style={[
                    styles.renewFieldBox,
                    styles.renewFieldBoxDisabled,
                  ]}
                >
                  <Text style={styles.renewFieldDisabledText}>e.g. 2028</Text>
                </View>
              </View>
            </View>

            <View style={styles.renewModalActions}>
              <Pressable
                style={styles.renewModalSecondary}
                onPress={() => setRenewalOpen(false)}
              >
                <Text style={styles.renewModalSecondaryText}>Close</Text>
              </Pressable>
              <View
                style={[
                  styles.renewModalSubmit,
                  styles.renewModalSubmitDisabled,
                ]}
                accessibilityElementsHidden
              >
                <Ionicons name="lock-closed" size={13} color="#FFFFFF" />
                <Text style={styles.renewModalSubmitText}>
                  Submit for review
                </Text>
              </View>
            </View>
            <Text style={styles.renewModalFootnote}>
              Submission is locked while your account is still valid.
              You'll see the unlock the first time you sign in within the
              renewal window — usually 30 days before expiry.
            </Text>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

/* ─── Components ─── */

function Section({
  icon,
  title,
  children,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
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
  pink,
}: {
  label: string;
  value?: string | number | null;
  full?: boolean;
  pink?: boolean;
}) {
  // Always render the slot — empty fields show a muted dash so the layout
  // stays consistent and the profile feels "complete" even when DB has
  // nothing for an optional field.
  const hasValue = value !== null && value !== undefined && value !== '';
  return (
    <View style={[styles.fieldChip, full && styles.fieldChipFull]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text
        style={[
          styles.fieldValue,
          pink && hasValue && styles.fieldValuePink,
          !hasValue && styles.fieldValueEmpty,
        ]}
        numberOfLines={3}
      >
        {hasValue ? String(value) : '—'}
      </Text>
    </View>
  );
}

/** Renders a single document tile (student card photo, CV, etc).
 *  When the URL is set, the tile is a tappable pink button that calls
 *  `onOpen` so the parent can pop an in-app MediaViewer with the right
 *  preview kind (image vs PDF). When empty it falls back to a muted
 *  "Not provided" pill so the slot stays visible. */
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

function ReviewCard({ review }: { review: Review }) {
  return (
    <View style={styles.reviewCard}>
      <View style={styles.reviewTop}>
        <Stars value={review.stars} />
        <Text style={styles.reviewDate}>{formatDate(review.createdAt)}</Text>
      </View>
      {review.comment ? (
        <Text style={styles.reviewText}>{review.comment}</Text>
      ) : null}
      <Text style={styles.reviewMeta}>
        {review.reviewerName} · {review.jobTitle}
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

function EmptyText({ text }: { text: string }) {
  return <Text style={styles.emptyText}>{text}</Text>;
}

function formatDate(date?: string | null) {
  if (!date) return null;
  return new Date(date).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatText(text?: string | null) {
  if (!text) return null;
  return text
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

/** Map approval-status enum (PENDING / APPROVED / REJECTED) to capitalised text. */
function formatApproval(raw?: string | null): string | null {
  if (!raw) return null;
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

/** Human-readable "expires in …" string from an ISO timestamp. Returns
 *  e.g. "in 14 days · 9 May 2026, 10:00" or "Expired 3 days ago" if the
 *  account validity has already lapsed. Falls back to a friendly
 *  "No expiration set yet" when the field is null. */
function formatExpiresIn(iso?: string | null): {
  text: string;
  detail: string | null;
  past: boolean;
  pending: boolean;
  /** Whole days until expiry (negative if already expired). Used by
   *  the top validity line to decide whether to render the Reapply /
   *  Pay actions (only inside the last 7 days). */
  withinDays: number;
} {
  if (!iso) {
    return {
      text: 'No expiry date set yet',
      detail:
        "We'll show your renewal deadline here once your account is approved.",
      past: false,
      pending: true,
      withinDays: Number.POSITIVE_INFINITY,
    };
  }
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) {
    return {
      text: 'No expiry date set yet',
      detail: null,
      past: false,
      pending: true,
      withinDays: Number.POSITIVE_INFINITY,
    };
  }
  const now = new Date();
  const msDiff = target.getTime() - now.getTime();
  const absMin = Math.floor(Math.abs(msDiff) / (60 * 1000));
  const days = Math.floor(absMin / (60 * 24));
  const hours = Math.floor((absMin % (60 * 24)) / 60);
  const mins = absMin % 60;
  // Pick the right granularity: days for ≥ 1 day, otherwise hours +
  // mins so the count keeps moving as expiry gets close.
  let rel = '';
  if (days >= 1) {
    rel = `${days} day${days === 1 ? '' : 's'}`;
    if (hours > 0) rel += `, ${hours} hour${hours === 1 ? '' : 's'}`;
  } else if (hours >= 1) {
    rel = `${hours} hour${hours === 1 ? '' : 's'}`;
    if (mins > 0) rel += `, ${mins} min${mins === 1 ? '' : 's'}`;
  } else {
    rel = `${Math.max(mins, 1)} min${mins === 1 ? '' : 's'}`;
  }
  const detail = target.toLocaleString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const withinDays = Math.floor(msDiff / (1000 * 60 * 60 * 24));
  if (msDiff < 0) {
    return { text: `Expired ${rel} ago`, detail, past: true, pending: false, withinDays };
  }
  return { text: `Expires in ${rel}`, detail, past: false, pending: false, withinDays };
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
  headerChipText: {
    color: PINK,
    fontWeight: '900',
    fontSize: 11,
  },

  /* ── Golden validity line ──
     Slim, single-line notice that sits at the very top of the
     student's own profile to replace the older popup/button flow.
     Gold palette (FFF8E1 background, FCD34D border, A35E00 ink)
     matches the existing "premium/pro" convention used elsewhere
     in the app. Flips to a red palette once the account has
     actually expired so it can't be ignored. */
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
  validityLineBtnPay: {
    backgroundColor: '#FFF',
    borderColor: '#FCD34D',
  },
  validityLineBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 11 },
  validityLineBtnTextDark: { color: '#A35E00', fontWeight: '900', fontSize: 11 },

  /* "Tap to view all N reviews →" hint that sits under the
     first 3 reviews when the section is being used as a
     preview/handoff to the dedicated reviews page. */
  seeAllHint: {
    color: PINK,
    fontWeight: '900',
    fontSize: 12,
    textAlign: 'center',
    paddingTop: 4,
  },

  /* ── Hero ── */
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
  // Tiny pink "expand" badge on the avatar so the click affordance is
  // visible without overwhelming the hero card.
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
  heroLineText: {
    fontSize: 12,
    color: TEXT_MUTED,
    fontWeight: '700',
    flexShrink: 1,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  verifiedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: PINK,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  verifiedChipText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
  },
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
  ratingText: {
    fontSize: 11,
    color: TEXT_DARK,
    fontWeight: '800',
  },
  expiredChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#DC2626',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  expiredChipText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
  },

  /* ── Expired banner ── */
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
  renewButtonText: {
    color: PINK,
    fontSize: 12,
    fontWeight: '900',
  },

  /* ── Section card ── */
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
  sectionTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: TEXT_DARK,
  },

  description: {
    fontSize: 13.5,
    lineHeight: 20,
    color: TEXT_DARK,
    fontWeight: '600',
  },
  // Muted italic style when bio is empty — matches the chip empty-slot
  // treatment so the page reads as consistent.
  descriptionEmpty: {
    color: '#9CA3AF',
    fontStyle: 'italic',
    fontWeight: '500',
  },

  /* ── Two-column row ── */
  twoCol: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    alignItems: 'flex-start',
  },
  twoColStacked: { flexDirection: 'column' },
  half: {
    flexBasis: '49%',
    flexGrow: 1,
    minWidth: 320,
    gap: 12,
  },
  full: { width: '100%', gap: 12 },

  /* ── Field chips ── */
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
  fieldChipFull: {
    flexBasis: '100%',
    minWidth: '100%',
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: TEXT_MUTED,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  fieldValue: {
    fontSize: 13,
    fontWeight: '800',
    color: TEXT_DARK,
  },
  fieldValuePink: { color: PINK },
  // Muted dash for empty fields — keeps the slot rendered for layout
  // stability while signalling "no value yet".
  fieldValueEmpty: {
    color: '#C2C5D1',
    fontWeight: '700',
  },

  /* ── Documents ── */
  // Two columns at any width — each doc tile takes ~half so student card
  // and CV sit side by side. Wraps on narrow screens.
  docTilesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  // Student card + CV tiles always sit two-up. The earlier minWidth of
  // 200 was forcing them to wrap to one-up on a 360-px phone — dropped
  // to 140 so the wrap only kicks in on the very narrowest viewports.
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
  docTileActive: {
    backgroundColor: PINK,
  },
  docTileEmpty: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  docTileIconActive: {
    width: 30, height: 30, borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  docTileIconEmpty: {
    width: 30, height: 30, borderRadius: 9,
    backgroundColor: '#F1F1F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  docTileLabel: {
    fontSize: 11.5,
    fontWeight: '900',
    color: TEXT_DARK,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  docTileLabelActive: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#FFFFFF',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  docTileSubActive: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.85)',
    fontWeight: '700',
  },
  docTileSubEmpty: {
    fontSize: 11,
    color: '#9CA3AF',
    fontWeight: '700',
  },

  /* ── Skills ── */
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
  skillText: {
    fontSize: 11,
    color: PINK,
    fontWeight: '900',
  },

  /* ── Reviews ── */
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

  /* ── Completed jobs ── */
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
  completedSubtitle: {
    fontSize: 11,
    color: TEXT_MUTED,
    fontWeight: '700',
  },

  /* ── Action toolbar ── */
  // A single horizontal row of compact pill buttons that sit underneath
  // the profile. Replaces the older three stacked 46-tall buttons — much
  // lighter visually and the row wraps on narrow screens.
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
  actionPillPrimary: {
    backgroundColor: PINK,
  },
  actionPillPrimaryText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '900',
  },
  actionPillOutline: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: PINK,
  },
  actionPillOutlineText: {
    color: PINK,
    fontSize: 12,
    fontWeight: '900',
  },
  actionPillDanger: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#DC2626',
  },
  actionPillDangerText: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: '900',
  },

  /* ── Account renewal card (own profile only) ── */
  // Extra breathing room above the renewal block so it reads as a
  // separate "pro-member" notice and not just another section card.
  renewSpacer: {
    marginTop: 26,
  },

  // Section header ABOVE the renewal card — gold-accented eyebrow that
  // clearly separates this from the rest of the profile. The user
  // wanted "extra info" to be obvious without making them think
  // something is wrong. Layout: thin gold rule line on each side of a
  // centered "EXTRA INFO" pill + bold title.
  renewSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  renewSectionStripe: {
    flex: 1,
    height: 1.5,
    backgroundColor: '#E9C77F',
    borderRadius: 999,
  },
  renewSectionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFF6E0',
    borderWidth: 1,
    borderColor: '#E9C77F',
  },
  renewSectionBadgeText: {
    color: '#7A4500',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  renewSectionTitle: {
    color: '#A35E00',
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  // Pink-and-gold renewal card. Stronger shadow + thicker pink contour
  // catch the eye at the bottom of the profile.
  renewCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: PINK_BORDER,
    borderRadius: 20,
    padding: 16,
    gap: 12,
    shadowColor: PINK,
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  // Gold pill at the very top of the renewal card. Same convention
  // most apps use for "Pro / Premium" upsell strips.
  renewRibbon: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFF1C6',
    borderWidth: 1,
    borderColor: '#F2C75A',
  },
  renewRibbonText: {
    color: '#A35E00',
    fontWeight: '900',
    fontSize: 10.5,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  // When the account is already expired the card switches to a slightly
  // bolder pink wash so the user notices it at the bottom of the page.
  renewCardPast: {
    backgroundColor: '#FFF0F6',
  },
  renewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  renewIconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  renewIconBoxPast: {
    backgroundColor: '#DC2626',
  },
  renewKicker: {
    fontSize: 10,
    fontWeight: '900',
    color: PINK,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  renewTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: TEXT_DARK,
    marginTop: 1,
  },
  renewDetail: {
    fontSize: 11.5,
    color: TEXT_MUTED,
    fontWeight: '600',
    marginTop: 2,
  },
  renewBody: {
    fontSize: 12.5,
    lineHeight: 18,
    color: TEXT_DARK,
    fontWeight: '600',
  },
  // 2-up grid that explains the two paths (renew via student card or
  // convert to Other User). Stacks on narrow screens via flexWrap.
  renewOptionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  renewOption: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 240,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 14,
    padding: 12,
  },
  renewOptionIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Gold-tinted variant for the "Graduated? → pay to convert" option so
  // the upgrade path reads visually different from the free renewal.
  renewOptionIconGold: {
    backgroundColor: '#FFF1C6',
    borderColor: '#F2C75A',
  },
  renewOptionTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: TEXT_DARK,
  },
  renewOptionText: {
    fontSize: 11.5,
    lineHeight: 16,
    color: TEXT_MUTED,
    fontWeight: '600',
  },
  renewButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: PINK,
  },
  renewButtonText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 12,
  },
  renewFootnote: {
    fontSize: 10.5,
    color: TEXT_MUTED,
    fontWeight: '700',
    fontStyle: 'italic',
  },

  /* ── Renewal preview modal ── */
  renewModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(8, 2, 22, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  renewModalCard: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    gap: 12,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 14 },
    elevation: 8,
  },
  renewModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  renewModalIconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  renewModalTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: TEXT_DARK,
  },
  renewModalSubtitle: {
    fontSize: 11,
    color: PINK,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 2,
  },
  renewModalClose: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: '#F1F1F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  renewModalNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    borderRadius: 12,
    padding: 12,
  },
  renewModalNoteText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    color: TEXT_DARK,
    fontWeight: '600',
  },
  renewField: { gap: 4 },
  renewFieldRow: {
    flexDirection: 'row',
    gap: 10,
  },
  renewFieldLabel: {
    fontSize: 10,
    fontWeight: '900',
    color: TEXT_MUTED,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  renewFieldBox: {
    minHeight: 40,
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FAFAFD',
  },
  renewFieldBoxDisabled: {
    backgroundColor: '#F4F4F8',
    borderStyle: 'dashed',
  },
  renewFieldDisabledText: {
    fontSize: 12,
    color: '#9CA3AF',
    fontWeight: '700',
    flex: 1,
  },
  renewModalActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  renewModalSecondary: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  renewModalSecondaryText: {
    color: PINK,
    fontWeight: '900',
    fontSize: 13,
  },
  renewModalSubmit: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    backgroundColor: PINK,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  // Muted pink so users see the button is there but locked.
  renewModalSubmitDisabled: {
    backgroundColor: '#F4B4CD',
  },
  renewModalSubmitText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 13,
  },
  renewModalFootnote: {
    fontSize: 10.5,
    color: TEXT_MUTED,
    fontWeight: '700',
    fontStyle: 'italic',
    marginTop: 2,
  },

  pressed: { opacity: 0.88, transform: [{ scale: 0.99 }] },

  /* ── Empty states ── */
  emptyText: {
    fontSize: 12,
    color: TEXT_MUTED,
    fontWeight: '600',
    fontStyle: 'italic',
    padding: 4,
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
