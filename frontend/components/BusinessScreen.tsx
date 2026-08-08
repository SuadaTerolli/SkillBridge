import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from 'react-native';

import CityField from '@/components/CityField';
import FilterAutocomplete from '@/components/FilterAutocomplete';
import { API_BASE_URL } from '@/lib/api';

const isWeb = Platform.OS === 'web';
// Use the platform-aware base URL from lib/api so that on a real phone in
// Expo Go we hit the dev box's LAN IP instead of the device's own localhost.
const API_URL = API_BASE_URL;

type Mode = 'student' | 'other-user' | 'guest';

type Business = {
  id: string;
  businessName: string;
  logoUrl?: string | null;
  description?: string | null;
  industry?: string | null;
  businessCity: string;
  businessCountry: string;
  companySize?: string | null;
  averageStars?: number | null;
  reviewCount?: number;
};

export default function BusinessScreen({ mode }: { mode: Mode }) {
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [filteredBusinesses, setFilteredBusinesses] = useState<Business[]>([]);
  const [search, setSearch] = useState('');
  const [city, setCity] = useState('');
  const [industry, setIndustry] = useState('');
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);

  // Narrow-web only — at phone-sized browser widths the three-up
  // filter row leaves each field ~120 px wide and the placeholder /
  // selected text gets clipped. We detect that here and stack the
  // filters vertically below, giving every field full container width.
  // Wide web and native mobile keep their row layout (the user
  // explicitly asked us not to touch them).
  const { width: viewportWidth } = useWindowDimensions();
  const isNarrowWeb = isWeb && viewportWidth < 900;

  useEffect(() => {
    fetchBusinesses();
  }, []);

  useEffect(() => {
    // Filter 1 (search) is now BUSINESS NAME ONLY — the previous version
    // also matched against industry, which made the dedicated industry
    // filter feel redundant.
    const result = businesses.filter((business) => {
      const matchesName = search.trim()
        ? business.businessName
            .toLowerCase()
            .includes(search.toLowerCase())
        : true;

      const matchesCity = city.trim()
        ? business.businessCity.toLowerCase().includes(city.toLowerCase())
        : true;

      const matchesIndustry = industry.trim()
        ? (business.industry ?? '')
            .toLowerCase()
            .includes(industry.toLowerCase())
        : true;

      return matchesName && matchesCity && matchesIndustry;
    });

    setFilteredBusinesses(result);
  }, [search, city, industry, businesses]);

  // Track fetch errors so the UI can show a real message + retry
  // button instead of an infinite spinner. Previously failures
  // silently logged to console and the user just stared at a spinner
  // because `setLoading(false)` did fire but `businesses` stayed []
  // — looked indistinguishable from "still loading".
  const [fetchError, setFetchError] = useState<string | null>(null);

  const fetchBusinesses = async () => {
    // AbortController + 15 s timeout so a stuck network or a slow
    // backend cold-start surfaces as a retryable error rather than
    // a permanent spinner. The default fetch has no timeout — on a
    // dead LAN IP the request can hang for the OS-level TCP
    // timeout (~75 s on macOS) before failing, which is the "loads
    // forever" symptom the user reported.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      setLoading(true);
      setFetchError(null);

      const response = await fetch(`${API_URL}/api/businesses`, {
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Server responded ${response.status}`);
      }

      const data = await response.json();
      setBusinesses(data);
      setFilteredBusinesses(data);
    } catch (error: any) {
      const isAbort = error?.name === 'AbortError';
      console.log('Businesses fetch error:', error);
      setFetchError(
        isAbort
          ? 'The server is taking too long to respond. Please try again.'
          : 'Could not load businesses. Please check your connection and try again.',
      );
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  };

  // DB-backed dropdown lists — every distinct business name from the
  // loaded `/api/businesses` response (filter 1), and every distinct
  // industry (filter 3). These are passed straight to FilterAutocomplete
  // which handles "show all on focus, narrow as you type".
  const nameOptions = useMemo(() => {
    const out = new Set<string>();
    for (const b of businesses) if (b.businessName) out.add(b.businessName);
    return Array.from(out);
  }, [businesses]);
  const industryOptions = useMemo(() => {
    const out = new Set<string>();
    for (const b of businesses) if (b.industry) out.add(b.industry);
    return Array.from(out);
  }, [businesses]);

  const handleBusinessPress = (businessId: string) => {
    if (mode === 'guest') {
      // Guests can see the public business profile (description, contact,
      // reviews) but NOT the jobs the business posts. The backend's
      // /api/businesses/{id}/public endpoint already excludes jobs.
      router.push(`/guest/businesses/${businessId}` as any);
      return;
    }

    if (mode === 'student') {
      router.push(`/student/businesses/${businessId}` as any);
      return;
    }

    router.push(`/other-user/businesses/${businessId}` as any);
  };

  return (
    <View style={styles.wrapper}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Businesses</Text>
            <Text style={styles.subtitle}>
              Browse active businesses and discover opportunities on SkillBridge.
            </Text>
          </View>

          {mode === 'guest' && (
            <Pressable
              style={styles.signInButton}
              onPress={() => router.push('/auth/sign-in')}
            >
              <Ionicons name="log-in-outline" size={18} color="#FFFFFF" />
              <Text style={styles.signInText}>Sign in</Text>
            </Pressable>
          )}
        </View>

        {/* Pink hint banner for students/other-users — the bottom nav
            "Home" tab pops a submenu with Businesses + Jobs, which
            isn't always discoverable just from the icon. Rendered on
            both web and mobile so the cross-search action is always
            in view. */}
        {(mode === 'student' || mode === 'other-user') ? (
          <View style={styles.homeHint}>
            <Ionicons name="information-circle-outline" size={14} color="#FF0A6C" />
            <Text style={styles.homeHintText}>
              Tap <Text style={styles.homeHintBold}>Home</Text> to
              search for <Text style={styles.homeHintBold}>jobs</Text>.
            </Text>
          </View>
        ) : null}

        {/* All three filters share one row on web. Filter 1 is the
            DB-backed Business name dropdown (every business in the
            database, narrowing as the user types). Filter 2 uses
            CityField in "anywhere" mode — Google Places suggestions
            without a country picker. Filter 3 is the DB-backed
            Industry dropdown. */}
        <View style={styles.filtersCard}>
          <View
            style={[
              styles.filterRow,
              // Narrow-web override: stack vertically so each filter
              // input gets the full container width and its placeholder
              // text (e.g. "Start typing or pick from the list") fits
              // on one line. Wide web and native are unchanged.
              isNarrowWeb && styles.filterRowStackedSmallWeb,
            ]}
          >
            <View
              style={[
                styles.filterFieldWrap,
                isWeb && { flex: 1 },
                isNarrowWeb && styles.filterFieldFullWidthSmallWeb,
              ]}
            >
              <FilterAutocomplete
                label="Business name"
                placeholder="Start typing or pick from the list"
                icon="business-outline"
                value={search}
                onChange={setSearch}
                items={nameOptions}
                /* Match the City pill on this row — the
                   FilterAutocomplete default (height 46, radius 14,
                   font 13.5) was taller than the cityInputOverride
                   it sits next to. */
                inputBoxStyle={styles.smallInputBox}
                inputStyle={styles.input}
              />
            </View>

            <View
              style={[
                styles.filterFieldWrap,
                isWeb && { flex: 1 },
                isNarrowWeb && styles.filterFieldFullWidthSmallWeb,
              ]}
            >
              <Text style={styles.cityLabel}>City</Text>
              <CityField
                label=""
                allowAnywhere
                value={city}
                onChange={setCity}
                placeholder="Start typing a city…"
                inputStyle={styles.cityInputOverride}
              />
            </View>

            <View
              style={[
                styles.filterFieldWrap,
                isWeb && { flex: 1 },
                isNarrowWeb && styles.filterFieldFullWidthSmallWeb,
              ]}
            >
              <FilterAutocomplete
                label="Industry"
                placeholder="Start typing or pick from the list"
                icon="briefcase-outline"
                value={industry}
                onChange={setIndustry}
                items={industryOptions}
                inputBoxStyle={styles.smallInputBox}
                inputStyle={styles.input}
              />
            </View>
          </View>
        </View>

        {loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color="#FF0A6C" />
            <Text style={styles.loadingText}>Loading businesses...</Text>
          </View>
        ) : fetchError ? (
          // Real error state — shows the message AND a retry button
          // so the user can recover without reloading the whole page.
          // Previously a failed fetch silently logged and the user
          // saw the "No businesses found" empty state, which is
          // misleading when the cause is a backend hang.
          <View style={styles.emptyBox}>
            <Ionicons name="cloud-offline-outline" size={42} color="#FF0A6C" />
            <Text style={styles.emptyTitle}>Couldn&apos;t load businesses</Text>
            <Text style={styles.emptyText}>{fetchError}</Text>
            <Pressable
              style={({ pressed }) => [
                styles.retryButton,
                pressed && { opacity: 0.85 },
              ]}
              onPress={fetchBusinesses}
              accessibilityRole="button"
            >
              <Text style={styles.retryButtonText}>Try again</Text>
            </Pressable>
          </View>
        ) : filteredBusinesses.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="business-outline" size={42} color="#FF0A6C" />
            <Text style={styles.emptyTitle}>No businesses found</Text>
            <Text style={styles.emptyText}>
              Try changing your search filters.
            </Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {filteredBusinesses.map((business) => (
              <Pressable
                key={business.id}
                style={styles.card}
                onPress={() => handleBusinessPress(business.id)}
              >
                <View style={styles.cardTop}>
                  {business.logoUrl ? (
                    <Image
                      source={{ uri: business.logoUrl }}
                      style={styles.logo}
                      resizeMode="cover"
                    />
                  ) : (
                    <View style={styles.logoPlaceholder}>
                      <Ionicons name="business" size={26} color="#FF0A6C" />
                    </View>
                  )}

                  <View style={styles.cardTitleBox}>
                    <Text style={styles.businessName} numberOfLines={1}>
                      {business.businessName}
                    </Text>

                    <Text style={styles.industry} numberOfLines={1}>
                      {business.industry || 'Business'}
                    </Text>
                  </View>
                </View>

                <Text style={styles.description} numberOfLines={3}>
                  {business.description || 'No description provided yet.'}
                </Text>

                <View style={styles.infoRow}>
                  <Ionicons name="location-outline" size={16} color="#FF0A6C" />
                  <Text style={styles.infoText} numberOfLines={1}>
                    {business.businessCity}, {business.businessCountry}
                  </Text>
                </View>

                {business.companySize && (
                  <View style={styles.infoRow}>
                    <Ionicons name="people-outline" size={16} color="#FF0A6C" />
                    <Text style={styles.infoText}>{business.companySize}</Text>
                  </View>
                )}

                <View style={styles.footer}>
                  <View style={styles.rating}>
                    <Ionicons name="star" size={15} color="#FFB800" />
                    <Text style={styles.ratingText}>
                      {business.averageStars
                        ? business.averageStars.toFixed(1)
                        : 'New'}
                    </Text>
                    <Text style={styles.reviewText}>
                      ({business.reviewCount || 0})
                    </Text>
                  </View>

                  <Ionicons
                    name={mode === 'guest' ? 'lock-closed-outline' : 'arrow-forward'}
                    size={18}
                    color="#FF0A6C"
                  />
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>

      <SignInRequiredModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
      />
    </View>
  );
}

function SignInRequiredModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <View style={styles.modalIcon}>
            <Ionicons name="lock-closed-outline" size={34} color="#FF0A6C" />
          </View>

          <Text style={styles.modalTitle}>Sign in required</Text>

          <Text style={styles.modalText}>
            You need to sign in to see the full information.
          </Text>

          <View style={styles.modalButtons}>
            <Pressable style={styles.cancelButton} onPress={onClose}>
              <Text style={styles.cancelText}>Not now</Text>
            </Pressable>

            <Pressable
              style={styles.modalSignInButton}
              onPress={() => {
                onClose();
                router.push('/auth/sign-in');
              }}
            >
              <Text style={styles.modalSignInText}>Sign in</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/* Old SuggestionList helper removed — every filter now uses
   FilterAutocomplete (DB-backed dropdown) or CityField (Google Places
   suggestions), both of which encapsulate their own dropdown UI. */

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    // Soft pink background to match the rest of the app's pink page
    // family. Was #F8F8FC (off-white) which made this screen the only
    // listing not in pink. The student/guest/other-user business lists
    // all share this component.
    backgroundColor: '#FFF7FB',
  },

  page: {
    padding: isWeb ? 34 : 18,
    paddingBottom: isWeb ? 40 : 100,
  },

  header: {
    flexDirection: isWeb ? 'row' : 'column',
    justifyContent: 'space-between',
    alignItems: isWeb ? 'center' : 'flex-start',
    gap: 16,
    marginBottom: 22,
  },

  title: {
    fontSize: isWeb ? 34 : 28,
    fontWeight: '900',
    color: '#100525',
  },

  subtitle: {
    fontSize: 15,
    color: '#6B7280',
    marginTop: 6,
    maxWidth: 650,
    lineHeight: 22,
  },

  signInButton: {
    height: 46,
    paddingHorizontal: 20,
    borderRadius: 15,
    backgroundColor: '#FF0A6C',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  signInText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 14,
  },

  // Pink hint banner on mobile so students discover the bottom-nav
  // Home submenu without poking around.
  homeHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  homeHintText: {
    flex: 1,
    color: '#100525',
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  homeHintBold: {
    color: '#FF0A6C',
    fontWeight: '900',
  },

  filtersCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 16,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#F1E7EF',
  },

  // White input with a clear pink contour so the filter row reads
  // as a branded filter strip instead of three generic search boxes.
  // The contour matches the eyebrow / chip palette used elsewhere
  // (FFD8E7 with the pink-light FFF0F6 backdrop on hover-equivalent
  // states would be the natural extension on web).
  searchBox: {
    height: 50,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  // Wrapper around each filter input so the suggestion dropdown can
  // sit directly below it without disturbing the row flex layout.
  // Per-filter wrapper. Mobile now gets flex:1 + minWidth:0 so the
  // three filter fields share the single row evenly without one
  // pushing the others off-screen (the user asked for the row
  // layout on phone instead of the previous column stack).
  filterFieldWrap: {
    width: '100%',
    flex: isWeb ? undefined : 1,
    minWidth: 0,
  },
  // Row layout on every viewport — was column on mobile, the user
  // wants the 3 filters in one row there too.
  filterRow: {
    flexDirection: 'row',
    gap: isWeb ? 12 : 6,
  },
  // Narrow-web only — flips the filter row to a column so each input
  // gets the full container width and its long placeholder text fits.
  // Wide web and native are unchanged.
  filterRowStackedSmallWeb: {
    flexDirection: 'column',
    gap: 10,
  },
  // Narrow-web companion to filterFieldFullWidthSmallWeb — cancels the
  // `flex: 1` we set on web above so a stacked field stretches to
  // 100% of the parent instead of collapsing to its intrinsic width.
  filterFieldFullWidthSmallWeb: {
    flex: undefined as any,
    width: '100%',
    alignSelf: 'stretch',
  },

  // White input — same pink-contour treatment as searchBox so the
  // three filters look like one row of identical branded fields.
  // height + minHeight + maxHeight are all set to the SAME value so
  // the pill can't grow taller because of its inner icon spacing
  // (which is what produced the "Business Name / Industry are taller
  // than City" mismatch the user reported).
  smallInputBox: {
    flex: 1,
    height: 42,
    minHeight: 42,
    maxHeight: 42,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  input: {
    flex: 1,
    fontSize: 13,
    color: '#111827',
    outlineStyle: 'none' as any,
  },

  // Label that sits above the CityField when it's used inline in the
  // filter row — keeps typography parity with the other two
  // FilterAutocomplete labels.
  cityLabel: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    marginBottom: 6,
  },
  // CityField input style override — EXACT same values as
  // smallInputBox so all three pills in the filter row render at
  // the same height (42 px) and same font (13). height + minHeight
  // + maxHeight locked together to prevent intrinsic-content
  // growth on iOS / react-native-web.
  cityInputOverride: {
    height: 42,
    minHeight: 42,
    maxHeight: 42,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    paddingHorizontal: 12,
    fontSize: 13,
    color: '#111827',
  },

  loadingBox: {
    marginTop: 60,
    alignItems: 'center',
    gap: 12,
  },

  loadingText: {
    color: '#6B7280',
    fontWeight: '600',
  },

  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 34,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#F1E7EF',
  },

  emptyTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#100525',
    marginTop: 12,
  },

  emptyText: {
    color: '#6B7280',
    marginTop: 6,
    textAlign: 'center',
    maxWidth: 320,
  },

  // Pink retry button shown inside the error state. Mirrors the
  // primary-button look used across the rest of the auth chrome.
  retryButton: {
    marginTop: 16,
    backgroundColor: '#FF0A6C',
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 12,
  },
  retryButtonText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },

  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 18,
  },

  card: {
    width: isWeb ? '31.7%' : '100%',
    minWidth: isWeb ? 280 : undefined,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: '#F1E7EF',
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },

  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },

  logo: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: '#FFF0F6',
  },

  logoPlaceholder: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },

  cardTitleBox: {
    flex: 1,
  },

  businessName: {
    fontSize: 17,
    fontWeight: '900',
    color: '#100525',
  },

  industry: {
    fontSize: 13,
    color: '#FF0A6C',
    fontWeight: '700',
    marginTop: 3,
  },

  description: {
    fontSize: 14,
    color: '#6B7280',
    lineHeight: 21,
    minHeight: 62,
    marginBottom: 14,
  },

  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 7,
  },

  infoText: {
    fontSize: 13,
    color: '#374151',
    fontWeight: '600',
    flex: 1,
  },

  footer: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },

  ratingText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#111827',
  },

  reviewText: {
    fontSize: 12,
    color: '#9CA3AF',
    fontWeight: '600',
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(16, 5, 37, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 22,
  },

  modalBox: {
    width: isWeb ? 420 : '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    padding: 26,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 22,
    elevation: 8,
  },

  modalIcon: {
    width: 70,
    height: 70,
    borderRadius: 22,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },

  modalTitle: {
    fontSize: 24,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 8,
    textAlign: 'center',
  },

  modalText: {
    fontSize: 15,
    color: '#6B7280',
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 24,
  },

  modalButtons: {
    width: '100%',
    flexDirection: 'row',
    gap: 12,
  },

  cancelButton: {
    flex: 1,
    height: 50,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },

  cancelText: {
    color: '#374151',
    fontWeight: '800',
  },

  modalSignInButton: {
    flex: 1,
    height: 50,
    borderRadius: 16,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },

  modalSignInText: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
});