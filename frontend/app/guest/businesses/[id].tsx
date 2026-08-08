import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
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
import BusinessMapView from '@/components/BusinessMapView';
import MediaViewer, { MediaKind } from '@/components/MediaViewer';
import { API_BASE_URL } from '@/lib/api';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const TEXT_DARK = '#100525';
const TEXT_MUTED = '#6B7280';

type Review = {
  id: string;
  reviewerName: string;
  jobTitle: string;
  stars: number;
  comment: string | null;
  createdAt: string;
};

type Business = {
  id: string;
  businessName: string;
  contactPersonName: string | null;
  logoUrl: string | null;
  description: string | null;
  industry: string | null;
  websiteUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  businessCity: string | null;
  businessCountry: string | null;
  businessAddress: string | null;
  postalCode: string | null;
  companySize: string | null;
  foundedYear: number | null;
  latitude: number | string | null;
  longitude: number | string | null;
  averageStars: number | null;
  reviewCount: number;
  reviews?: Review[];
};

/**
 * Guest-facing business detail. Per the spec, guests see ONLY the public
 * business info — no jobs, no email, no internal fields. Renders the
 * BusinessPublicResponse from /api/businesses/{id}/public.
 */
export default function GuestBusinessDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const [business, setBusiness] = useState<Business | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // In-app media viewer for the logo.
  const [viewer, setViewer] = useState<{
    visible: boolean;
    url: string | null;
    kind: MediaKind;
    title?: string;
  }>({ visible: false, url: null, kind: 'avatar' });
  const closeViewer = () => setViewer((v) => ({ ...v, visible: false }));

  // Two columns on a roomy screen, single column on phone / narrow web.
  const twoColumn = width >= 820;

  useEffect(() => {
    if (id) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const load = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await fetch(`${API_URL}/api/businesses/${id}/public`);
      if (!res.ok) throw new Error('Failed to load business');
      setBusiness(await res.json());
    } catch {
      setError('Could not load business profile.');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={PINK} />
          <Text style={styles.centerText}>Loading business…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error || !business) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text style={styles.errorText}>{error || 'Business not found.'}</Text>
          <Pressable style={styles.retryButton} onPress={load}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  // Build the location string for the header subtitle.
  const headerLocation = [business.businessCity, business.businessCountry]
    .filter(Boolean)
    .join(', ');

  // Map gating — only render when both coordinates are numeric and non-empty.
  const lat = Number(business.latitude);
  const lng = Number(business.longitude);
  const showMap =
    business.latitude != null &&
    business.longitude != null &&
    business.latitude !== '' &&
    business.longitude !== '' &&
    !Number.isNaN(lat) &&
    !Number.isNaN(lng);

  // Pretty company-size label — backend stores the SIZE_x_y enum value.
  const sizeLabel = formatCompanySize(business.companySize);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.page}>
          {/* TOP ROW — back button + soft "Business profile" chip. */}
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
              <Ionicons name="business-outline" size={12} color={PINK} />
              <Text style={styles.headerChipText}>Business profile</Text>
            </View>
          </View>

          {/* HERO — logo + name + industry + rating + quick location line. */}
          <View style={styles.hero}>
            <View style={styles.heroAccent} pointerEvents="none" />
            <View style={styles.heroRow}>
              {business.logoUrl ? (
                <Pressable
                  onPress={() =>
                    setViewer({
                      visible: true,
                      url: business.logoUrl,
                      kind: 'avatar',
                      title: 'Business logo',
                    })
                  }
                  style={({ pressed }) => [pressed && { opacity: 0.85 }]}
                  accessibilityLabel="Open business logo"
                >
                  <Image source={{ uri: business.logoUrl }} style={styles.logo} />
                  <View style={styles.logoBadge} pointerEvents="none">
                    <Ionicons name="expand-outline" size={10} color="#FFFFFF" />
                  </View>
                </Pressable>
              ) : (
                <View style={styles.logoPlaceholder}>
                  <Ionicons name="business-outline" size={32} color={PINK} />
                </View>
              )}
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.title} numberOfLines={2}>
                  {business.businessName}
                </Text>
                {headerLocation ? (
                  <View style={styles.headerLine}>
                    <Ionicons
                      name="location-outline"
                      size={13}
                      color={TEXT_MUTED}
                    />
                    <Text style={styles.headerLineText}>{headerLocation}</Text>
                  </View>
                ) : null}
                <View style={styles.chipRow}>
                  {business.industry ? (
                    <View style={styles.industryBadge}>
                      <Text style={styles.industryText}>{business.industry}</Text>
                    </View>
                  ) : null}
                  {/* Guest viewers can still inspect reviews — the
                      /reviews/business/{id} page is auth-optional. */}
                  <Pressable
                    style={({ pressed }) => [
                      styles.ratingPill,
                      pressed && { opacity: 0.85 },
                    ]}
                    onPress={() =>
                      router.push(`/reviews/business/${business.id}` as any)
                    }
                    accessibilityRole="button"
                    accessibilityLabel="View all reviews for this business"
                  >
                    <Stars value={business.averageStars || 0} />
                    <Text style={styles.ratingText}>
                      {business.averageStars
                        ? business.averageStars.toFixed(1)
                        : '0.0'}{' '}
                      · {business.reviewCount || 0} reviews
                    </Text>
                    <Ionicons name="chevron-forward" size={11} color="#FF0A6C" />
                  </Pressable>
                </View>
              </View>
            </View>
          </View>

          {/* DESCRIPTION — always rendered for layout consistency. Muted
              italic fallback when the business hasn't written one yet. */}
          <Section icon="document-text-outline" title="About this business">
            <Text
              style={[
                styles.description,
                !business.description && styles.descriptionEmpty,
              ]}
            >
              {business.description ||
                'This business hasn\'t added a description yet.'}
            </Text>
          </Section>

          {/* TWO-COLUMN ROW on web: left = Location (with map), right =
              Business details. Stacked on phone/mobile. */}
          <View
            style={[
              styles.twoColRow,
              !twoColumn && styles.twoColRowStacked,
            ]}
          >
            {/* LOCATION + MAP — the headline data block per the new spec.
                Country / city / address shown as chips, with the map
                embedded directly below as trailing content. The
                Section is flagged `stretch` so its map grows to match
                the (taller) Business-details + Contact column on the
                right. Same trick used in the student business page. */}
            <View style={twoColumn ? styles.halfColStretch : styles.fullCol}>
              <Section icon="location-outline" title="Location" stretch>
                <ChipGrid>
                  <Chip label="Country" value={business.businessCountry} />
                  <Chip label="City" value={business.businessCity} />
                  <Chip label="Postal code" value={business.postalCode} />
                  <Chip label="Address" value={business.businessAddress} full />
                </ChipGrid>
                {/* Map slot is always rendered so the guest view matches
                    the business's own profile exactly. */}
                <View style={styles.mapBox}>
                  {showMap ? (
                    <BusinessMapView
                      latitude={business.latitude as any}
                      longitude={business.longitude as any}
                      businessName={business.businessName}
                      // Web: fill the slot left below the chip grid so
                      // the map ends at the same baseline as the
                      // parallel column. Mobile: keep the fixed 200 px
                      // default so a ScrollView can't pass us an
                      // unbounded height.
                      fillParent={isWeb}
                    />
                  ) : (
                    <View style={styles.mapPlaceholder}>
                      <Ionicons name="map-outline" size={26} color={PINK} />
                      <Text style={styles.mapPlaceholderTitle}>
                        No location pinned yet
                      </Text>
                      <Text style={styles.mapPlaceholderSub}>
                        This business hasn't dropped a pin on the map.
                      </Text>
                    </View>
                  )}
                </View>
              </Section>
            </View>

            {/* BUSINESS DETAILS — industry, founded year, size. Same
                chip pattern as every other surface so the guest view
                matches the business's own profile exactly. */}
            <View style={twoColumn ? styles.halfCol : styles.fullCol}>
              <Section icon="briefcase-outline" title="Business details">
                <ChipGrid>
                  <Chip
                    label="Contact person"
                    value={business.contactPersonName}
                    full
                  />
                  <Chip label="Industry" value={business.industry} />
                  <Chip
                    label="Founded year"
                    value={
                      business.foundedYear
                        ? String(business.foundedYear)
                        : null
                    }
                  />
                  <Chip label="Company size" value={sizeLabel} />
                </ChipGrid>
              </Section>

              {/* Contact — phone, contact email, website all rendered as
                  chips with the website also clickable. Slots always
                  shown (with a muted "—" when empty) so the layout never
                  shifts and the guest view stays consistent. */}
              <Section icon="call-outline" title="Contact">
                <ChipGrid>
                  <Chip label="Phone" value={business.contactPhone} />
                  <Chip label="Email" value={business.contactEmail} full />
                  <Chip label="Website" value={business.websiteUrl} full />
                </ChipGrid>
                {business.websiteUrl ? (
                  <Pressable
                    style={styles.linkRow}
                    onPress={() => Linking.openURL(business.websiteUrl!)}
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

          {/* SIGN-IN CTA — the moment of friction. Pink-tinted, large
              tap target on both web and mobile. */}
          <View style={styles.signInCard}>
            <View style={styles.signInIconBox}>
              <Ionicons name="lock-closed" size={22} color={PINK} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.signInTitle}>
                Want to see jobs and apply?
              </Text>
              <Text style={styles.signInText}>
                Sign in or create an account to view this business's job offers
                and apply directly.
              </Text>
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.signInButton,
                pressed && { opacity: 0.88 },
              ]}
              onPress={() => router.push('/auth/sign-in')}
            >
              <Text style={styles.signInButtonText}>Sign in</Text>
              <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
            </Pressable>
          </View>

          {/* Inline reviews list removed — they should only appear
              behind the "View all reviews" pill near the top of the
              page (which routes to /reviews/business/{id}). */}
        </View>
      </ScrollView>

      <MediaViewer
        visible={viewer.visible}
        url={viewer.url}
        kind={viewer.kind}
        title={viewer.title}
        onClose={closeViewer}
      />
    </SafeAreaView>
  );
}

/* ─── Components ─── */

function Section({
  icon,
  title,
  children,
  stretch = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  children: React.ReactNode;
  /** When true, the section's card grows to fill its parent's height
   *  and the body fills the leftover vertical space — used by the
   *  Location card so its map can match the combined height of the
   *  Business-details + Contact column on the right. */
  stretch?: boolean;
}) {
  return (
    <View style={[styles.section, stretch && styles.sectionStretch]}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionIconBox}>
          <Ionicons name={icon} size={15} color={PINK} />
        </View>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View style={stretch && styles.sectionBodyStretch}>{children}</View>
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
  // Always render the slot — empty values show a muted dash so the page
  // matches the user's own profile (where slots are persistent).
  const hasValue = value !== null && value !== undefined && value !== '';
  return (
    <View style={[styles.fieldChip, full && styles.fieldChipFull]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text
        style={[styles.fieldValue, !hasValue && styles.fieldValueEmpty]}
        numberOfLines={2}
      >
        {hasValue ? String(value) : '—'}
      </Text>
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

function formatDate(date: string | null) {
  if (!date) return '';
  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatCompanySize(raw: string | null): string | null {
  if (!raw) return null;
  switch (raw) {
    case 'SIZE_1_10':
      return '1 – 10 employees';
    case 'SIZE_11_50':
      return '11 – 50 employees';
    case 'SIZE_51_200':
      return '51 – 200 employees';
    case 'SIZE_201_500':
      return '201 – 500 employees';
    case 'SIZE_500_PLUS':
      return '500+ employees';
    default:
      return raw;
  }
}

/* ─── Styles ─── */

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFF7FB' },
  scroll: { paddingBottom: 80 },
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
    top: 0,
    left: 0,
    right: 0,
    height: 76,
    backgroundColor: PINK_LIGHT,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    position: 'relative',
  },
  logo: {
    width: 74,
    height: 74,
    borderRadius: 22,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  logoPlaceholder: {
    width: 74,
    height: 74,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Tiny pink "expand" badge on the logo so the click affordance is
  // visible. Matches the business own-profile.
  logoBadge: {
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
  title: {
    fontSize: isWeb ? 24 : 20,
    fontWeight: '900',
    color: TEXT_DARK,
  },
  headerLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerLineText: {
    fontSize: 12,
    color: TEXT_MUTED,
    fontWeight: '700',
  },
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
  industryText: {
    fontSize: 11,
    color: PINK,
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
    paddingVertical: 4,
  },
  starsRow: { flexDirection: 'row', gap: 1 },
  ratingText: {
    fontSize: 11,
    color: TEXT_DARK,
    fontWeight: '800',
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
  descriptionEmpty: {
    color: '#9CA3AF',
    fontStyle: 'italic',
    fontWeight: '500',
  },

  /* ── Two-column row ── */
  twoColRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    // 'stretch' so the LEFT column (Location + map) grows to match
    // the height of the RIGHT column (Business details + Contact).
    // The map inside has flex:1, so the leftover vertical space in
    // the stretched column is absorbed by the map → its bottom edge
    // lines up exactly with the Contact card on the right.
    alignItems: 'stretch',
  },
  twoColRowStacked: {
    flexDirection: 'column',
  },
  halfCol: {
    flexBasis: '49%',
    flexGrow: 1,
    minWidth: 320,
    gap: 12,
  },
  // Same as halfCol but used for the LEFT (Location) column. Adds
  // alignItems:'stretch' on the cross axis so the inner Section can
  // flexGrow to match the right column's combined height (Business
  // details + Contact). Same approach as the student business page.
  halfColStretch: {
    flexBasis: '49%',
    flexGrow: 1,
    minWidth: 320,
    gap: 12,
    alignItems: 'stretch',
  },
  // Inside a halfColStretch, the Location section needs flex:1 so it
  // fills the column height. Combined with the map's flex:1 below,
  // the map will stretch down to the same baseline as the right
  // column's two cards.
  sectionStretch: {
    flex: 1,
  },
  sectionBodyStretch: {
    flex: 1,
  },
  fullCol: {
    width: '100%',
    gap: 12,
  },

  /* ── Field chip ── */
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
  fieldValueEmpty: {
    color: '#C2C5D1',
    fontWeight: '700',
  },

  mapBox: {
    marginTop: 12,
    width: '100%',
    // On web the map fills the leftover vertical space inside the
    // Location card via flex:1 (combined with sectionStretch +
    // sectionBodyStretch) so the bottom edge lines up exactly with
    // the right column (Business details + Contact). A small
    // minHeight keeps the map readable when the right column is
    // unusually short. On mobile the two columns stack so the map
    // just gets a comfortable fixed height.
    flex: isWeb ? 1 : undefined,
    minHeight: isWeb ? 180 : 200,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#F1F1F6',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  // Empty-state shown inside the map slot when no coordinates are set.
  mapPlaceholder: {
    flex: 1,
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

  /* ── Link rows in Contact card ── */
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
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
  linkText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
    color: TEXT_DARK,
  },
  linkUnderline: {
    color: PINK,
    textDecorationLine: 'underline',
  },

  /* ── Sign-in CTA ── */
  signInCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: PINK_LIGHT,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    flexWrap: 'wrap',
  },
  signInIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: TEXT_DARK,
    marginBottom: 2,
  },
  signInText: {
    fontSize: 12,
    color: TEXT_DARK,
    fontWeight: '700',
    lineHeight: 17,
  },
  signInButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: PINK,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
  },
  signInButtonText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 12.5,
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

  /* ── Loading / error ── */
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
