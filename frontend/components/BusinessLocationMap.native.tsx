/**
 * BusinessLocationMap (native)
 *
 * Interactive map for the business edit-profile page on iOS / Android.
 * Mirrors the web variant feature-for-feature:
 *   • Pan with one finger, pinch to zoom.
 *   • Tap anywhere on the map to drop the pin at that lat/lng.
 *   • Drag the marker for fine-tuning.
 *   • Google Places autocomplete search overlay at the top.
 *   • "Open in Maps" pill at the bottom that hands the current
 *     coordinates off to Apple Maps (iOS) / Google Maps (Android).
 *
 * Every coordinate change calls `onLocationChange(lat, lng)`, which the
 * parent Edit Profile screen wires into its latitude / longitude form
 * fields so the picked spot is persisted on save.
 *
 * ─── Why this looks different from the web file ───────────────────────
 * The user has now reported THREE times that the map "doesn't show at
 * all on mobile". The earliest fix used StyleSheet.absoluteFillObject;
 * the second tried `onLayout` to defer mounting until a measured size
 * arrived. Both failed in production — react-native-maps simply paints
 * blank in our ScrollView context, and `onLayout` either didn't fire
 * with usable dimensions or fired too late.
 *
 * The third (current) approach removes the measurement dance entirely:
 *   • Width comes from `Dimensions.get('window').width` minus the
 *     known horizontal page padding. The MapView gets an explicit
 *     pixel width on the very first render — no waiting, no
 *     conditional mount, no blank initial frame.
 *   • Height comes from the `height` prop the parent passes in.
 *   • A `Dimensions.addEventListener('change', …)` rerun handles
 *     rotation and split-view resizing.
 *
 * That covers every situation we've actually seen in the wild without
 * relying on react-native-maps to paint into a percentage-sized parent
 * (which is the unreliable path).
 */
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import MapView, {
  MapPressEvent,
  Marker,
  MarkerDragStartEndEvent,
  PROVIDER_GOOGLE,
  Region,
} from 'react-native-maps';

const PINK = '#FF0A6C';
const GOOGLE_MAPS_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';
// Web's default zoom is 15 → translate to a ~0.01° delta on each axis
// for a comparable view on a phone screen.
const INITIAL_ZOOM_DELTA = 0.01;

/**
 * Total horizontal padding the map's parent applies on mobile, in pixels.
 * This is how much we subtract from the viewport width to get the actual
 * available map width.
 *
 * Breakdown:
 *   • Edit-profile page: scrollContent has paddingHorizontal: 14
 *   • Section card:      padding: 14
 *   • Each side counted once, so total = (14 + 14) × 2 = 56.
 *
 * If you change the page padding, update this constant — there's no
 * way to read it back at runtime without onLayout (which we deliberately
 * stopped relying on; see the file header).
 */
const HORIZONTAL_PAGE_PADDING = 56;

type Props = {
  latitude: string;
  longitude: string;
  onLocationChange: (lat: string, lng: string) => void;
  /** Pixel height for the map. The web build accepts the same prop. */
  height?: number;
};

type PlaceSuggestion = {
  placeId: string;
  mainText: string;
  secondaryText: string;
};

export default function BusinessLocationMap({
  latitude,
  longitude,
  onLocationChange,
  height = 280,
}: Props) {
  // Tirana fallback when no coords are saved yet — matches the web
  // default-center so a fresh business profile starts at the same point.
  const initialLat = latitude ? Number(latitude) : 41.3275;
  const initialLng = longitude ? Number(longitude) : 19.8189;

  const [selected, setSelected] = useState({
    latitude: initialLat,
    longitude: initialLng,
  });

  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searching, setSearching] = useState(false);

  // ─── EXPLICIT MAP DIMENSIONS ─────────────────────────────────────
  // The map width is computed from the viewport width MINUS the
  // known page padding. This is the most defensive way to give
  // react-native-maps a real pixel value on the very first render —
  // no waiting on onLayout (which has now twice failed to produce a
  // usable size in this exact screen).
  const [mapWidth, setMapWidth] = useState(() => {
    const screenWidth = Dimensions.get('window').width;
    // Math.max so a degenerate ultra-narrow viewport (or split view)
    // still gets a positive width — MapView ignored or zero-width
    // values are exactly the case that gives us the blank-map bug.
    return Math.max(screenWidth - HORIZONTAL_PAGE_PADDING, 200);
  });

  // Listen for rotation / split-view changes so the map width tracks
  // the viewport. Cleanup the subscription on unmount.
  useEffect(() => {
    const subscription = Dimensions.addEventListener('change', ({ window }) => {
      setMapWidth(Math.max(window.width - HORIZONTAL_PAGE_PADDING, 200));
    });
    return () => {
      subscription.remove();
    };
  }, []);

  const mapRef = useRef<MapView | null>(null);

  // Re-sync the local marker if the parent form's lat/lng fields are
  // edited manually (user types coordinates into the inputs).
  useEffect(() => {
    if (latitude && longitude) {
      const lat = Number(latitude);
      const lng = Number(longitude);
      if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
        setSelected({ latitude: lat, longitude: lng });
      }
    }
  }, [latitude, longitude]);

  // Debounced Google Places autocomplete — fires 300 ms after the user
  // stops typing. Skips on empty / too-short queries and when no key.
  useEffect(() => {
    const q = query.trim();
    if (!q || q.length < 2) {
      setSuggestions([]);
      return;
    }
    if (!GOOGLE_MAPS_API_KEY) return;
    const handle = setTimeout(() => {
      void fetchSuggestions(q).then((list) => setSuggestions(list));
    }, 300);
    return () => clearTimeout(handle);
  }, [query]);

  const flyTo = (lat: number, lng: number) => {
    setSelected({ latitude: lat, longitude: lng });
    onLocationChange(lat.toString(), lng.toString());
    if (mapRef.current) {
      const region: Region = {
        latitude: lat,
        longitude: lng,
        latitudeDelta: INITIAL_ZOOM_DELTA,
        longitudeDelta: INITIAL_ZOOM_DELTA,
      };
      mapRef.current.animateToRegion(region, 400);
    }
  };

  const onMapPress = (event: MapPressEvent) => {
    const { latitude: lat, longitude: lng } = event.nativeEvent.coordinate;
    setSelected({ latitude: lat, longitude: lng });
    onLocationChange(lat.toString(), lng.toString());
  };

  const onMarkerDragEnd = (event: MarkerDragStartEndEvent) => {
    const { latitude: lat, longitude: lng } = event.nativeEvent.coordinate;
    setSelected({ latitude: lat, longitude: lng });
    onLocationChange(lat.toString(), lng.toString());
  };

  const handlePickSuggestion = async (s: PlaceSuggestion) => {
    setQuery(s.mainText);
    setSuggestions([]);
    Keyboard.dismiss();
    setSearching(true);
    try {
      const place = await fetchPlaceLocation(s.placeId);
      if (place) flyTo(place.lat, place.lng);
    } finally {
      setSearching(false);
    }
  };

  const clearSearch = () => {
    setQuery('');
    setSuggestions([]);
  };

  /**
   * Hand the current coordinates off to the system maps app for
   * navigation. Matches web's "Open in Google Maps" button — only the
   * destination differs (Apple Maps on iOS via `maps:` URL, Google
   * Maps on Android via `geo:`).
   */
  const openInMaps = () => {
    const lat = selected.latitude;
    const lng = selected.longitude;
    let url: string;
    if (Platform.OS === 'ios') {
      url = `http://maps.apple.com/?ll=${lat},${lng}&q=${lat},${lng}`;
    } else {
      url = `geo:${lat},${lng}?q=${lat},${lng}`;
    }
    Linking.openURL(url).catch(() => {
      // Final fallback — the universal Google Maps URL works in any
      // browser, including on devices where neither app is installed.
      void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`);
    });
  };

  return (
    <View style={[styles.container, { width: mapWidth, height }]}>
      {/* Inner clip carries the rounded corners. width + height come
          straight from state — no '100%', no flex, no onLayout. */}
      <View style={[styles.innerClip, { width: mapWidth, height }]}>
        <MapView
          ref={mapRef}
          // iOS uses Apple Maps (provider = undefined) so the map
          // paints without needing an Apple-side Google Maps SDK
          // key whitelist. Android uses Google Maps via the
          // configured EXPO_PUBLIC_GOOGLE_MAPS_API_KEY.
          provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
          // Explicit pixel dimensions — not absoluteFillObject. The
          // values come from Dimensions on mount + a 'change' listener
          // for rotation, so MapView always has a known size at first
          // paint, which is the fix for the "blank map on mobile" bug.
          style={{ width: mapWidth, height }}
          initialRegion={{
            latitude: selected.latitude,
            longitude: selected.longitude,
            latitudeDelta: INITIAL_ZOOM_DELTA,
            longitudeDelta: INITIAL_ZOOM_DELTA,
          }}
          onPress={onMapPress}
          // Full gesture set — matches web's gestureHandling="greedy".
          scrollEnabled
          zoomEnabled
          rotateEnabled
          pitchEnabled
          showsUserLocation={false}
          showsMyLocationButton={false}
          zoomControlEnabled={Platform.OS === 'android'}
        >
          <Marker
            coordinate={{
              latitude: selected.latitude,
              longitude: selected.longitude,
            }}
            draggable
            onDragEnd={onMarkerDragEnd}
            pinColor={PINK}
          />
        </MapView>
      </View>

      {/* Search overlay — same position and styling as the web variant. */}
      <View style={styles.searchOverlay} pointerEvents="box-none">
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={16} color={PINK} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search street, place or business…"
            placeholderTextColor="#A0A4B0"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />
          {query.length > 0 ? (
            <Pressable onPress={clearSearch} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color="#9CA3AF" />
            </Pressable>
          ) : null}
          {searching ? (
            <ActivityIndicator size="small" color={PINK} />
          ) : null}
        </View>

        {suggestions.length > 0 ? (
          <View style={styles.suggestionsList}>
            {suggestions.map((s) => (
              <Pressable
                key={s.placeId}
                style={({ pressed }) => [
                  styles.suggestionRow,
                  pressed && { backgroundColor: '#FFF0F6' },
                ]}
                onPress={() => handlePickSuggestion(s)}
              >
                <Ionicons name="location-outline" size={14} color={PINK} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.suggestionMain} numberOfLines={1}>
                    {s.mainText}
                  </Text>
                  {s.secondaryText ? (
                    <Text style={styles.suggestionSub} numberOfLines={1}>
                      {s.secondaryText}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>

      {/* Bottom-right "Open in Maps" pill. Anchored to the bottom edge
          of the map so it's always visible regardless of how the user
          has panned. The hint text was sharing space with the pill in
          a horizontal row before, which caused the pill to render
          vertically when the available width was tight (the user
          reported a screenshot of this); we now anchor the pill on
          its own and put the hint above the search box on a separate
          line, keeping the layout predictable. */}
      <Pressable
        style={({ pressed }) => [
          styles.openInMaps,
          pressed && { opacity: 0.88 },
        ]}
        onPress={openInMaps}
        accessibilityRole="button"
        accessibilityLabel="Open in Maps"
      >
        <Ionicons name="navigate-outline" size={13} color="#FFFFFF" />
        <Text style={styles.openInMapsText}>Open in Maps</Text>
      </Pressable>
    </View>
  );
}

/* ─── Google Places API helpers ──────────────────────────────────── */

let warnedAboutKey = false;
function warnNoKey() {
  if (warnedAboutKey) return;
  warnedAboutKey = true;
  console.warn(
    '[SkillBridge] Map search is disabled because '
    + 'EXPO_PUBLIC_GOOGLE_MAPS_API_KEY is not set in the frontend .env.',
  );
}

async function fetchSuggestions(input: string): Promise<PlaceSuggestion[]> {
  if (!GOOGLE_MAPS_API_KEY) {
    warnNoKey();
    return [];
  }
  try {
    const res = await fetch(
      'https://places.googleapis.com/v1/places:autocomplete',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
        },
        body: JSON.stringify({ input, languageCode: 'en' }),
      },
    );
    if (!res.ok) return [];
    const json = await res.json();
    const list: any[] = json.suggestions || [];
    return list
      .map((s) => s.placePrediction)
      .filter(Boolean)
      .map((p: any) => ({
        placeId: p.placeId ?? p.place ?? '',
        mainText:
          p.structuredFormat?.mainText?.text ?? p.text?.text ?? '',
        secondaryText:
          p.structuredFormat?.secondaryText?.text ?? '',
      }));
  } catch {
    return [];
  }
}

async function fetchPlaceLocation(
  placeId: string,
): Promise<{ lat: number; lng: number } | null> {
  if (!GOOGLE_MAPS_API_KEY || !placeId) return null;
  try {
    const res = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
      {
        headers: {
          'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
          'X-Goog-FieldMask': 'location',
        },
      },
    );
    if (!res.ok) return null;
    const json = await res.json();
    const loc = json.location;
    if (!loc) return null;
    return { lat: Number(loc.latitude), lng: Number(loc.longitude) };
  } catch {
    return null;
  }
}

const styles = StyleSheet.create({
  // Container — explicit width AND height applied inline at render
  // time. No '100%', no flex. No `overflow:'hidden'` here either; the
  // inner clip carries that to avoid the iOS MKMapView "blank tile
  // under the clipping layer" bug.
  container: {
    position: 'relative',
    backgroundColor: '#F1F1F6',
    borderRadius: 18,
    alignSelf: 'center',
  },
  // Inner wrapper carrying the rounded clip. Same explicit pixel
  // dimensions as the container.
  innerClip: {
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#F1F1F6',
  },

  /* ── Search overlay ── */
  searchOverlay: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    zIndex: 30,
    elevation: 30,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#100525',
    paddingVertical: 0,
  },
  suggestionsList: {
    marginTop: 6,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
    maxHeight: 220,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
  },
  suggestionMain: {
    fontSize: 13,
    color: '#100525',
    fontWeight: '700',
  },
  suggestionSub: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2,
  },

  /* ── Open-in-Maps pill anchored to the bottom right ── */
  openInMaps: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: PINK,
    shadowColor: PINK,
    shadowOpacity: 0.28,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
    zIndex: 20,
  },
  openInMapsText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
});
