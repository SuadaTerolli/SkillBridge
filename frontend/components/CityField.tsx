/**
 * CityField — Google Places Autocomplete restricted to cities, scoped to
 * the country the user already selected in CountryField.
 *
 * Stores just the plain city name as a string (e.g. "Tirana", "Milan") so
 * the existing backend column doesn't need to change.
 *
 * Cost: Google Places Autocomplete bills per session. The free Maps
 * Platform credit ($200/mo) covers ~70k autocomplete requests — way more
 * than a school project will use. Same Google Cloud account / API key as
 * Maps; you just need the Places API enabled.
 */
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
// react-dom is only available on web — we use createPortal to escape
// every CSS stacking context / transform-containing-block trap and
// render the dropdown directly under <body>. The require sits behind
// a Platform guard so the native bundler doesn't try to bundle it.
const ReactDOM: any =
  Platform.OS === 'web' ? require('react-dom') : null;

const isWeb = Platform.OS === 'web';
const PINK = '#FF0062';
const DARK = '#101828';
const GRAY = '#6B7280';

type Suggestion = {
  description: string;
  place_id: string;
  structured: { mainText: string; secondaryText: string };
};

type Props = {
  label?: string;
  required?: boolean;
  hint?: string;
  /** ISO 3166-1 alpha-2 — restricts results to one country. */
  countryCode?: string;
  /** Current city name. */
  value: string;
  /** Called when the user picks a suggestion (or types their own). */
  onChange: (cityName: string) => void;
  /** Override label / hint typography from the call-site (e.g. the
   *  edit-profile pages use a 10px uppercase muted label). */
  labelStyle?: any;
  hintStyle?: any;
  /** Override the TextInput style so call-sites can match the
   *  surrounding form's colour and shape (e.g. business / other-user
   *  edit-profile use a light-grey input with a softer border). */
  inputStyle?: any;
  /** When true, the field is editable AND suggests globally even
   *  without a `countryCode`. Used by filter screens that browse the
   *  whole marketplace (no country picker). Default false — keeps the
   *  original "pick a country first" UX for sign-up / edit-profile. */
  allowAnywhere?: boolean;
  /** Override the placeholder. */
  placeholder?: string;
};

const API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';

export default function CityField({
  label = 'City',
  required,
  hint,
  countryCode,
  value,
  onChange,
  labelStyle,
  hintStyle,
  inputStyle,
  allowAnywhere = false,
  placeholder,
}: Props) {
  const [query, setQuery] = useState(value);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  // Guard so a tap on a suggestion can't fire pick() twice (once via
  // onPressIn, once via onPress on platforms that dispatch both).
  const pickedRef = useRef(false);
  // Refs / state for the web `position: fixed` dropdown — same trick
  // FilterAutocomplete uses. On native we fall through to the absolute
  // dropdown which renders fine because RN doesn't trap layers in
  // CSS stacking contexts.
  const inputBoxRef = useRef<View | null>(null);
  const [rect, setRect] = useState<
    { top: number; left: number; width: number; bottom: number } | null
  >(null);

  // Keep external value in sync if the parent clears or rewrites it.
  useEffect(() => {
    if (value !== query) setQuery(value);
    // We deliberately depend ONLY on `value` so a parent re-render
    // doesn't fight with the user's in-progress typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // Debounced autocomplete fetch — fires 250ms after the user stops typing.
  useEffect(() => {
    if (!open) return;
    if (!query || query.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    if (!API_KEY) return;
    const handle = setTimeout(() => {
      fetchSuggestions(query.trim(), countryCode)
        .then((results) => setSuggestions(results))
        .catch(() => setSuggestions([]));
    }, 250);
    return () => clearTimeout(handle);
  }, [query, countryCode, open]);

  const handleType = (text: string) => {
    setQuery(text);
    setOpen(true);
    // Keep parent in sync — user can submit whatever they typed even if
    // they don't pick a suggestion.
    onChange(text);
  };

  const pick = (s: Suggestion) => {
    // Idempotent — calling pick twice with the same suggestion just
    // writes the same string twice, so the re-entrancy guard is
    // unnecessary; we still keep it to avoid two re-renders on
    // platforms that fire both onPressIn and onPress for one tap.
    if (pickedRef.current) return;
    pickedRef.current = true;
    setTimeout(() => { pickedRef.current = false; }, 400);
    const name = s.structured.mainText;
    // Write the chosen value to BOTH the local input state and the
    // parent state up front. Then close the dropdown — synchronously
    // is fine; React batches these into one render.
    setQuery(name);
    onChange(name);
    setSuggestions([]);
    setOpen(false);
    // On native, dismiss the keyboard so the focus race that was
    // eating the tap on Android stops happening.
    if (Platform.OS !== 'web') Keyboard.dismiss();
  };

  // Keep the on-screen rect of the input fresh while the dropdown is
  // open so the position:fixed list moves with scroll/resize.
  useEffect(() => {
    if (!isWeb || !open) return;
    const measure = () => {
      // react-native-web returns the underlying DOM node from ref. Cast
      // through unknown so TS doesn't complain about the platform-
      // specific shape, then defensively check for getBoundingClientRect.
      const dom = inputBoxRef.current as unknown as HTMLElement | null;
      if (!dom || typeof dom.getBoundingClientRect !== 'function') return;
      const r = dom.getBoundingClientRect();
      setRect({
        top: r.top,
        left: r.left,
        width: r.width,
        bottom: r.bottom,
      });
    };
    measure();
    // A second measure on the next frame catches the case where the
    // first measure runs before the layout settles (e.g. immediately
    // after focus changes the input's border width).
    const raf = typeof requestAnimationFrame !== 'undefined'
      ? requestAnimationFrame(measure)
      : null;
    // @ts-expect-error window typings
    window.addEventListener('scroll', measure, true);
    // @ts-expect-error window typings
    window.addEventListener('resize', measure);
    return () => {
      if (raf !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(raf);
      }
      // @ts-expect-error window typings
      window.removeEventListener('scroll', measure, true);
      // @ts-expect-error window typings
      window.removeEventListener('resize', measure);
    };
  }, [open]);

  return (
    // The bottom margin used to be 8 — fine when CityField stood
    // alone on a form row, but on the filter pages it sat NEXT to
    // FilterAutocomplete pills that have zero bottom margin, so the
    // city field's input ended up sitting lower than its siblings.
    // Drop the margin to 0; callers that need spacing add their own.
    <View style={[styles.field, !label && styles.fieldFlush]}>
      {/* Only render the label row when there's actually a label to
          show. The previous unconditional <Text> with an empty
          string still took up its `marginBottom: 6` height, which
          is what pushed the CityField input out of alignment with
          the sibling filter pills on the filter screens (those
          pass label=""). */}
      {label ? (
        <Text style={[styles.label, labelStyle]}>
          {label}
          {required && <Text style={styles.required}> *</Text>}
        </Text>
      ) : null}
      {!!hint && <Text style={[styles.hint, hintStyle]}>{hint}</Text>}

      {/* Row-flex wrapper around the TextInput. On iOS, TextInput
          has intrinsic-content sizing — `width: '100%'` alone wasn't
          enough to override it (we have to look at CountryField,
          which uses Pressable and works fine without this trick).
          flex-row + flex:1 on the input forces it to fill the row
          regardless of the text content's natural width. */}
      <View ref={inputBoxRef as any} style={styles.inputRow}>
        <TextInput
          style={[
            styles.input,
            inputStyle,
            focused && styles.inputFocused,
            // flex:1 inside the row-flex wrapper forces the input to
            // span the full available width on iOS, where the bare
            // `width: '100%'` cascade was being ignored due to
            // intrinsic-content sizing rules.
            { flex: 1, alignSelf: 'stretch' },
          ]}
          placeholder={
            placeholder
              ?? (countryCode || allowAnywhere
                ? 'Start typing your city…'
                : 'Pick a country first')
          }
          placeholderTextColor="#A0A4B0"
          value={query}
          editable={allowAnywhere || !!countryCode}
          onChangeText={handleType}
          onFocus={() => {
            setFocused(true);
            setOpen(true);
          }}
          onBlur={() => {
            setFocused(false);
            // Longer delay so a tap on a suggestion (which fires blur
            // first on web, then the pick on mouseup) still registers
            // before the dropdown unmounts.
            setTimeout(() => setOpen(false), 300);
          }}
        />
      </View>

      {open && suggestions.length > 0 && isWeb && rect && ReactDOM
        ? ReactDOM.createPortal(
            (
              // Portaled to document.body so no ancestor's transform
              // can trap our position: fixed dropdown.
              <View
                style={[
                  styles.dropdownWeb,
                  {
                    top: rect.bottom + 6,
                    left: rect.left,
                    width: rect.width,
                  },
                ]}
              >
                {suggestions.map((s) => (
                  <Pressable
                    key={s.place_id}
                    style={({ pressed }) => [
                      styles.row,
                      pressed && { backgroundColor: '#FFF0F6' },
                    ]}
                    onPressIn={() => pick(s)}
                    onPress={() => pick(s)}
                  >
                    <Ionicons name="location-outline" size={16} color={PINK} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowMain} numberOfLines={1}>
                        {s.structured.mainText}
                      </Text>
                      {!!s.structured.secondaryText && (
                        <Text style={styles.rowSub} numberOfLines={1}>
                          {s.structured.secondaryText}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                ))}
              </View>
            ),
            document.body,
          )
        : null}

      {/* NATIVE fallback — react-native doesn't support position:fixed,
         but its layer-based renderer doesn't suffer from the CSS stacking
         context trap either, so a plain absolute dropdown works fine. */}
      {open && suggestions.length > 0 && !isWeb && (
        <View style={styles.dropdownNative}>
          {suggestions.map((s) => (
            <Pressable
              key={s.place_id}
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: '#FFF0F6' },
              ]}
              onPressIn={() => pick(s)}
              onPress={() => pick(s)}
            >
              <Ionicons name="location-outline" size={16} color={PINK} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowMain} numberOfLines={1}>
                  {s.structured.mainText}
                </Text>
                {!!s.structured.secondaryText && (
                  <Text style={styles.rowSub} numberOfLines={1}>
                    {s.structured.secondaryText}
                  </Text>
                )}
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

/**
 * Hits the NEW Google Places Autocomplete API at
 * `https://places.googleapis.com/v1/places:autocomplete`.
 *
 * Why not the legacy `maps.googleapis.com/maps/api/place/autocomplete/json`?
 * The legacy REST endpoint does NOT send CORS headers, so on web the
 * browser refuses the response and the dropdown stays empty. The new
 * Places API DOES support CORS, so it works in both Expo Go (native)
 * and the browser without any backend proxy.
 *
 * Requirements:
 *   - The "Places API (New)" must be enabled in Google Cloud Console
 *     (in addition to "Maps SDK"). Go to
 *     https://console.cloud.google.com/apis/library/places.googleapis.com
 *     and click ENABLE.
 *   - The API key (EXPO_PUBLIC_GOOGLE_MAPS_API_KEY) must allow the
 *     Places API in its API Restrictions list.
 */
// Log once at module load if the Google Maps key is missing so the
// silent-failure mode (empty dropdown) has at least a diagnostic in the
// dev console. Without this, "cities don't suggest" looks like a bug in
// the component when the actual cause is a missing .env entry.
let warnedAboutKey = false;

async function fetchSuggestions(
  input: string,
  country?: string,
): Promise<Suggestion[]> {
  if (!API_KEY) {
    if (!warnedAboutKey) {
      warnedAboutKey = true;
      console.warn(
        '[SkillBridge] City autocomplete is disabled because '
        + 'EXPO_PUBLIC_GOOGLE_MAPS_API_KEY is not set in the frontend .env. '
        + 'Add the key and restart Expo to get city suggestions.',
      );
    }
    return [];
  }

  const body: Record<string, unknown> = {
    input,
    // Restrict to cities — see
    // https://developers.google.com/maps/documentation/places/web-service/place-types
    includedPrimaryTypes: ['locality', 'administrative_area_level_3'],
    languageCode: 'en',
  };
  if (country) {
    body.includedRegionCodes = [country.toLowerCase()];
  }

  try {
    const res = await fetch(
      'https://places.googleapis.com/v1/places:autocomplete',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': API_KEY,
        },
        body: JSON.stringify(body),
      },
    );
    if (!res.ok) return [];
    const json = await res.json();
    const list: any[] = json.suggestions || [];
    // Each suggestion is `{ placePrediction: { placeId, text, structuredFormat } }`.
    return list
      .map((s) => s.placePrediction)
      .filter(Boolean)
      .map((p: any) => ({
        description: p.text?.text ?? '',
        place_id: p.placeId ?? p.place ?? '',
        structured: {
          mainText: p.structuredFormat?.mainText?.text ?? p.text?.text ?? '',
          secondaryText: p.structuredFormat?.secondaryText?.text ?? '',
        },
      }));
  } catch {
    return [];
  }
}

const styles = StyleSheet.create({
  // The field itself owns a high z-index so its absolute-positioned
  // dropdown is rendered ABOVE later siblings (Address / Postal Code /
  // Phone). Without this, react-native-web stacks subsequent fields on
  // top of the dropdown, which is what produced the screenshot where
  // suggestions and the next field's label rendered on top of each other.
  // alignSelf:'stretch' so the field reliably fills its parent
  // section's width on mobile — otherwise a TextInput inside the
  // outer View could measure narrower than the surrounding Field
  // components (which is what the user reported as "City field is
  // smaller than every other field").
  field: {
    width: '100%',
    alignSelf: 'stretch',
    marginBottom: 8,
    position: 'relative',
    zIndex: 50,
    // react-native-web maps this to CSS `z-index`; Pressable has its own
    // stacking context which we have to break out of.
    elevation: 50,
  },
  /* Variant used when no label is passed (e.g. the filter rows on
     business search / student jobs home). Strips the bottom margin
     so the field sits flush, aligning the input with the sibling
     filter pills. */
  fieldFlush: {
    marginBottom: 0,
  },
  // Row-flex wrapper around the TextInput. `flex: 1` on the input
  // inside a flex-row forces full-width fill on iOS, where bare
  // `width: '100%'` is overridden by TextInput's intrinsic-content
  // sizing (the source of the "city field is as narrow as the city
  // name I typed" bug).
  inputRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    width: '100%',
    alignSelf: 'stretch',
  },
  label: { fontSize: 13, fontWeight: '700', color: '#111827', marginBottom: 6 },
  required: { color: PINK },
  hint: { fontSize: 11, color: GRAY, marginBottom: 6, lineHeight: 16 },
  // width + alignSelf force the TextInput to fill its parent on
  // every platform. Without them, RN's TextInput on iOS sizes to
  // its intrinsic content/placeholder width — which is what the
  // user was seeing as "the city field is as narrow as the x I
  // typed in it".
  input: {
    width: '100%',
    alignSelf: 'stretch',
    height: 46,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 11,
    paddingHorizontal: 13,
    fontSize: 14,
    color: DARK,
    backgroundColor: '#FFFFFF',
  },
  inputFocused: { borderColor: PINK, borderWidth: 1.5 },
  // WEB dropdown — position: fixed escapes every ancestor's stacking
  // context. Coordinates set inline from the input's bounding rect.
  dropdownWeb: {
    // @ts-expect-error react-native-web passes this through to CSS
    position: 'fixed',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    overflow: 'hidden',
    maxHeight: 300,
    zIndex: 100000,
    elevation: 100000,
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  // NATIVE fallback — RN's renderer doesn't have CSS stacking contexts
  // so absolute positioning works without z-index gymnastics.
  dropdownNative: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    marginTop: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    overflow: 'hidden',
    maxHeight: 280,
    zIndex: 10000,
    elevation: 10000,
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
  },
  rowMain: { fontSize: 14, color: DARK, fontWeight: '700' },
  rowSub: { fontSize: 11, color: GRAY, marginTop: 2 },
});
