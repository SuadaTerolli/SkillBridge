/**
 * PhoneField — split prefix (read-only, auto-filled from country) + digits.
 *
 * The prefix box shows "+355" once the user picks Albania (or "+39" for
 * Italy, etc.) and is NOT editable — it always matches the country picker.
 * The digits box accepts the local part of the number and validates it via
 * libphonenumber-js so we can tell the user "Albanian mobile numbers are 9
 * digits" instead of a generic length error.
 *
 * On submit, the parent should combine prefix+digits into a canonical
 * "+CCNNNNN" string via `combinePhone()` below.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AsYouType,
  getExampleNumber,
  isValidPhoneNumber,
  parsePhoneNumberFromString,
} from 'libphonenumber-js';
// Bundled JSON with one example number per country — used to show users the
// expected format ("e.g. 67 234 5678" for Albania).
import examples from 'libphonenumber-js/mobile/examples';

const isWeb = Platform.OS === 'web';
const PINK = '#FF0062';
const DARK = '#101828';
const GRAY = '#6B7280';

type Props = {
  label?: string;
  required?: boolean;
  hint?: string;
  /** ISO 3166-1 alpha-2 — comes from CountryField (e.g. "AL", "IT", "US"). */
  countryCode?: string;
  /** Calling code without the +, e.g. "355". Comes from CountryField. */
  callingCode?: string;
  /** Local part of the phone — digits only, no prefix. */
  value: string;
  onChange: (digits: string) => void;
  /** Override the built-in label / hint style so the field can match
   *  the host form's typography (uppercase 10px labels for the
   *  business edit-profile, etc.). Same pattern as CountryField /
   *  CityField. */
  labelStyle?: any;
  hintStyle?: any;
};

export default function PhoneField({
  label = 'Phone',
  required,
  hint,
  countryCode,
  callingCode,
  value,
  onChange,
  labelStyle,
  hintStyle,
}: Props) {
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);

  // Pretty-format as the user types (e.g. "672345678" → "67 234 5678" for AL).
  // Falls back to the raw digits when no country is picked yet.
  const formatted = useMemo(() => {
    if (!value) return '';
    if (!countryCode) return value;
    try {
      return new AsYouType(countryCode as any).input(value);
    } catch {
      return value;
    }
  }, [value, countryCode]);

  // Per-country example like "67 234 5678" so we can show "e.g. 67 234 5678".
  const example = useMemo(() => {
    if (!countryCode) return null;
    try {
      const ex = getExampleNumber(countryCode as any, examples);
      return ex ? ex.formatNational() : null;
    } catch {
      return null;
    }
  }, [countryCode]);

  // Validation state — only show after the user has typed something.
  const error = useMemo(() => {
    if (!touched || !value) return null;
    if (!callingCode) return 'Pick a country first.';
    const full = '+' + callingCode + value;
    try {
      if (!isValidPhoneNumber(full, countryCode as any)) {
        return example
          ? `Doesn't match a phone number for this country. Example: ${example}.`
          : "Doesn't match a valid phone number for this country.";
      }
    } catch {
      return 'Phone number could not be parsed.';
    }
    return null;
  }, [touched, value, callingCode, countryCode, example]);

  // Keep digits-only in state. The TextInput shows the formatted view.
  const onChangeText = (text: string) => {
    const digits = text.replace(/\D/g, '');
    onChange(digits);
  };

  const prefix = callingCode ? '+' + callingCode : '+ ?';

  return (
    <View style={styles.field}>
      <Text style={[styles.label, labelStyle]}>
        {label}
        {required && <Text style={styles.required}> *</Text>}
      </Text>
      {!!hint && <Text style={[styles.hint, hintStyle]}>{hint}</Text>}

      <View style={styles.row}>
        {/* Prefix — always read-only, comes from country picker. */}
        <View style={styles.prefixBox}>
          <Text style={callingCode ? styles.prefix : styles.prefixEmpty}>
            {prefix}
          </Text>
        </View>

        {/* Digits — what the user types. */}
        <TextInput
          style={[
            styles.input,
            focused && styles.inputFocused,
            error && styles.inputError,
          ]}
          placeholder={example ?? 'Enter your phone number'}
          placeholderTextColor="#A0A4B0"
          keyboardType="phone-pad"
          value={formatted}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setTouched(true);
          }}
          editable={!!callingCode}
        />
      </View>

      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

/**
 * Combine the calling code and local digits into a canonical phone number
 * for the database.  combinePhone("355", "67 234 5678") === "+355672345678"
 */
export function combinePhone(callingCode?: string | null, digits?: string | null): string | null {
  const cc = (callingCode || '').replace(/\D/g, '');
  const num = (digits || '').replace(/\D/g, '');
  if (!cc || !num) return null;
  return '+' + cc + num;
}

/**
 * Strict per-country validation — call this in the form's submit handler.
 * Returns null when the number is valid for that country, or a user-friendly
 * error string otherwise.
 */
export function validatePhoneForCountry(
  digits: string | undefined,
  callingCode: string | undefined,
  countryCode: string | undefined,
  optional = true,
): string | null {
  if (!digits || !digits.trim()) return optional ? null : 'Phone number is required.';
  if (!callingCode) return 'Pick a country first so we can validate the phone number.';
  const full = '+' + callingCode + digits.replace(/\D/g, '');
  try {
    const parsed = parsePhoneNumberFromString(full, countryCode as any);
    if (!parsed || !parsed.isValid()) {
      return "Phone number doesn't look right for the selected country.";
    }
  } catch {
    return 'Phone number could not be parsed.';
  }
  return null;
}

const styles = StyleSheet.create({
  field: { width: '100%', marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '700', color: '#111827', marginBottom: 6 },
  required: { color: PINK },
  hint: { fontSize: 11, color: GRAY, marginBottom: 6, lineHeight: 16 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  prefixBox: {
    minWidth: 70,
    paddingHorizontal: 12,
    height: 46,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
  },
  prefix: { fontSize: 14, fontWeight: '700', color: DARK },
  prefixEmpty: { fontSize: 14, color: '#A0A4B0' },
  input: {
    flex: 1,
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
  inputError: { borderColor: '#EF4444' },
  error: { fontSize: 11, color: '#EF4444', marginTop: 5, lineHeight: 16 },
});
