/**
 * FilterAutocomplete — branded pink filter input with a database-backed
 * dropdown.
 *
 * Behaviour
 * ─────────
 *   • On focus → opens a dropdown listing EVERY item from the `items`
 *     prop (capped to `maxItems`, default 10). The list represents the
 *     full set of values the caller has loaded from the backend.
 *   • As the user types → the list narrows to entries that contain the
 *     typed substring (case-insensitive).
 *   • Tap a row → the field is filled with the picked value and the
 *     dropdown closes. The user can still type freely (so they're not
 *     locked into picking an existing option).
 *   • Clear (×) chip → resets both the input and the parent value.
 *
 * Web rendering trick
 * ───────────────────
 *   The dropdown is rendered with `position: fixed` on web with
 *   coordinates computed from the input's getBoundingClientRect. This
 *   escapes every ancestor's stacking context, so the dropdown ALWAYS
 *   paints above page sections, empty-state cards, and result grids —
 *   the previous absolute-positioned approach kept getting trapped
 *   underneath siblings that had their own stacking context.
 */
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
// react-dom is only available on web — used to portal the dropdown
// to <body> so no ancestor transform / overflow can trap it.
const ReactDOM: any =
  Platform.OS === 'web' ? require('react-dom') : null;

const PINK = '#FF0A6C';
const PINK_BORDER = '#FFD8E7';
const isWeb = Platform.OS === 'web';

type Props = {
  /** Field label shown above the input (e.g. "Business name"). */
  label?: string;
  /** Placeholder when the field is empty. */
  placeholder?: string;
  /** Lucide-style icon shown on the left edge of the input. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** Controlled value — what the parent currently has set. */
  value: string;
  /** Fired on every text change AND on dropdown pick. */
  onChange: (next: string) => void;
  /** Full list of items to show. The component handles filtering. */
  items: string[];
  /** Maximum dropdown rows visible at once. Default 10. */
  maxItems?: number;
  /** Optional override style for the input wrapper (e.g. flex sizing). */
  style?: any;
  /** Override the pink-pill container so the three filter cells on
   *  the various search pages all match the smaller `inputBox`
   *  size when laid out side-by-side. The component otherwise ships
   *  with a height-46 / radius-14 default that's a bit taller than
   *  the other filter pills, which the user reported as visibly
   *  uneven on the filter rows. */
  inputBoxStyle?: any;
  /** Override the TextInput font/colour so the placeholder + value
   *  match the other filter inputs on the same row. */
  inputStyle?: any;
};

export default function FilterAutocomplete({
  label,
  placeholder,
  icon = 'search-outline',
  value,
  onChange,
  items,
  maxItems = 10,
  style,
  inputBoxStyle,
  inputStyle,
}: Props) {
  const [open, setOpen] = useState(false);
  const pickedRef = useRef(false);
  // Ref to the inputBox so we can measure its screen position on web
  // and place the dropdown via `position: fixed`. On native this is
  // unused — the absolute-positioned dropdown works fine because RN's
  // native renderer doesn't trap layers in CSS stacking contexts.
  const inputBoxRef = useRef<View | null>(null);
  const [rect, setRect] = useState<
    { top: number; left: number; width: number; bottom: number } | null
  >(null);

  // Compute the visible list: all items on empty query, filtered by
  // substring as the user types. De-duplicated, sorted alphabetically
  // for predictable order.
  const visibleItems = useMemo(() => {
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const raw of items) {
      const v = (raw ?? '').trim();
      if (!v) continue;
      const k = v.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      cleaned.push(v);
    }
    cleaned.sort((a, b) => a.localeCompare(b));
    const q = value.trim().toLowerCase();
    const filtered = q
      ? cleaned.filter((v) => v.toLowerCase().includes(q))
      : cleaned;
    return filtered.slice(0, maxItems);
  }, [items, value, maxItems]);

  // Recompute the on-screen rectangle whenever the dropdown is open. We
  // also keep it fresh on scroll + resize so the dropdown follows the
  // input if the page moves underneath it.
  useEffect(() => {
    if (!isWeb || !open) return;
    const measure = () => {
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

  const pick = (v: string) => {
    if (pickedRef.current) return;
    pickedRef.current = true;
    setTimeout(() => { pickedRef.current = false; }, 400);
    onChange(v);
    setOpen(false);
  };

  const showDropdown = open && visibleItems.length > 0;

  // The dropdown body itself — same on both platforms; only its parent
  // wrapper differs (web fixed, native absolute).
  const dropdownBody = (
    <ScrollView
      keyboardShouldPersistTaps="always"
      showsVerticalScrollIndicator={false}
      style={{ maxHeight: 260 }}
    >
      {visibleItems.map((it) => (
        <Pressable
          key={it}
          onPressIn={() => pick(it)}
          onPress={() => pick(it)}
          style={({ pressed }) => [
            styles.row,
            pressed && { backgroundColor: '#FFF0F6' },
          ]}
        >
          <Ionicons name={icon} size={12} color={PINK} />
          <Text style={styles.rowText} numberOfLines={1}>{it}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );

  return (
    <View style={[styles.field, style]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View ref={inputBoxRef as any} style={[styles.inputBox, inputBoxStyle]}>
        <Ionicons name={icon} size={15} color={PINK} />
        <TextInput
          style={[styles.input, inputStyle]}
          value={value}
          onChangeText={(t) => { onChange(t); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            // Slight delay so a tap on a suggestion still registers
            // before the dropdown unmounts.
            setTimeout(() => setOpen(false), 200);
          }}
          placeholder={placeholder}
          placeholderTextColor="#9CA3AF"
        />
        {value ? (
          <Pressable
            onPress={() => { onChange(''); setOpen(false); }}
            hitSlop={8}
          >
            <Ionicons name="close-circle" size={16} color="#9CA3AF" />
          </Pressable>
        ) : null}
      </View>

      {/* WEB: portal the dropdown to document.body and position it with
         position: fixed. Any ancestor with a transform (e.g.
         ScrollView's translateZ) would otherwise capture our
         position:fixed and offset the dropdown — portaling escapes
         that. NATIVE: position: absolute under the input is fine. */}
      {showDropdown && isWeb && rect && ReactDOM
        ? ReactDOM.createPortal(
            (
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
                {dropdownBody}
              </View>
            ),
            document.body,
          )
        : null}

      {showDropdown && !isWeb ? (
        <View style={styles.dropdownNative}>{dropdownBody}</View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    width: '100%',
    // No stacking-context bump here — the web dropdown is position-fixed
    // and escapes the parent layout; the native dropdown is absolutely
    // positioned under the input and overrides z-index inline.
  },
  label: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    marginBottom: 6,
  },
  inputBox: {
    height: 46,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: PINK_BORDER,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    flex: 1,
    fontSize: 13.5,
    color: '#111827',
    outlineStyle: 'none' as any,
  },

  // WEB dropdown — position: fixed so it floats above every page
  // section. Coordinates set inline from the input's bounding rect.
  dropdownWeb: {
    // @ts-expect-error react-native-web passes this through to CSS
    position: 'fixed',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: PINK_BORDER,
    overflow: 'hidden',
    // 10000+ keeps us above modal underlays but below crash overlays.
    zIndex: 100000,
    elevation: 100000,
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },

  // NATIVE dropdown — sits below the input within the same layer tree.
  dropdownNative: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    marginTop: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: PINK_BORDER,
    overflow: 'hidden',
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
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#FBE7EF',
  },
  rowText: { flex: 1, fontSize: 13, color: '#100525', fontWeight: '700' },
});
