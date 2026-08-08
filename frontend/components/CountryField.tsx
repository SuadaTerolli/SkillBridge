/**
 * CountryField — full-list country picker for sign-up forms.
 *
 * Self-contained: uses the static COUNTRIES list from lib/countries (no
 * dependency on react-native-country-picker-modal which hasn't been updated
 * since 2019 and breaks under React 19 / RN 0.81).
 *
 * Returns three things to the parent on selection:
 *   - countryName  e.g. "Albania"
 *   - cca2         ISO 3166-1 alpha-2, e.g. "AL"
 *   - callingCode  e.g. "355"  (used by PhoneField to auto-fill the prefix)
 */
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextStyle,
  View,
} from 'react-native';
import { COUNTRIES, Country } from '../lib/countries';

const isWeb = Platform.OS === 'web';
const PINK = '#FF0062';
const DARK = '#101828';
const GRAY = '#6B7280';

type Props = {
  label: string;
  required?: boolean;
  /** Current country NAME (e.g. "Albania"). */
  value?: string;
  /** Called when the user picks a country. */
  onSelect: (countryName: string, cca2: string, callingCode: string) => void;
  hint?: string;
  half?: boolean;
  /** Optional override so call-sites with a different label style (e.g.
   *  the edit-profile pages, which use a 10px uppercase muted label)
   *  can keep their typography uniform with their other inputs. */
  labelStyle?: StyleProp<TextStyle>;
  /** Same — lets call-sites theme the hint to match their family. */
  hintStyle?: StyleProp<TextStyle>;
  /** Override the trigger box style so the call-site can match the
   *  surrounding form's colour/shape (e.g. business edit-profile uses
   *  a light-grey input with a softer border). */
  inputStyle?: any;
};

export default function CountryField({
  label,
  required,
  value,
  onSelect,
  hint,
  half,
  labelStyle,
  hintStyle,
  inputStyle,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.cca2.toLowerCase().includes(q) ||
        c.callingCode.startsWith(q.replace(/^\+/, '')),
    );
  }, [query]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  return (
    <View style={[styles.field, half && styles.halfField]}>
      <Text style={[styles.label, labelStyle]}>
        {label}
        {required && <Text style={styles.required}> *</Text>}
      </Text>
      {!!hint && <Text style={[styles.hint, hintStyle]}>{hint}</Text>}

      <Pressable
        style={[styles.input, inputStyle]}
        onPress={() => setOpen(true)}
      >
        <Text style={value ? styles.value : styles.placeholder}>
          {value || 'Select country'}
        </Text>
        <Ionicons name="chevron-down" size={18} color="#A0A4B0" />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={close}
      >
        <View style={styles.overlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select your country</Text>
              <Pressable onPress={close} style={styles.closeButton}>
                <Ionicons name="close" size={20} color={DARK} />
              </Pressable>
            </View>

            <View style={styles.searchBox}>
              <Ionicons name="search" size={16} color={GRAY} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search by name, code, or calling code"
                placeholderTextColor="#A0A4B0"
                value={query}
                onChangeText={setQuery}
                autoFocus
              />
            </View>

            <FlatList
              data={filtered}
              keyExtractor={(c) => c.cca2}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <CountryRow
                  country={item}
                  selected={value === item.name}
                  onPress={() => {
                    onSelect(item.name, item.cca2, item.callingCode);
                    close();
                  }}
                />
              )}
              ListEmptyComponent={
                <Text style={styles.empty}>No country matches "{query}".</Text>
              }
              style={styles.list}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

function CountryRow({
  country,
  selected,
  onPress,
}: {
  country: Country;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: '#FFF0F6' },
        selected && { backgroundColor: '#FFE7F0' },
      ]}
    >
      <Text style={styles.flagEmoji}>{country.flag}</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowName} numberOfLines={1}>
          {country.name}
        </Text>
      </View>
      <Text style={styles.rowCode}>+{country.callingCode}</Text>
      {selected && (
        <Ionicons
          name="checkmark"
          size={18}
          color={PINK}
          style={{ marginLeft: 8 }}
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { width: '100%', marginBottom: 14 },
  halfField: { width: '48%' },
  label: { fontSize: 13, fontWeight: '700', color: '#111827', marginBottom: 6 },
  required: { color: PINK },
  hint: { fontSize: 11, color: GRAY, marginBottom: 6, lineHeight: 16 },
  input: {
    height: 46,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 11,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
  },
  value: { fontSize: 14, color: DARK },
  placeholder: { fontSize: 14, color: '#A0A4B0' },

  // Modal
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(16, 5, 37, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '85%',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 22,
    elevation: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: DARK },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 11,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: DARK,
    outlineStyle: 'none' as any,
  },
  list: { flexGrow: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 12,
    borderRadius: 9,
  },
  flagEmoji: { fontSize: 22 },
  rowName: { fontSize: 14, color: DARK, fontWeight: '600' },
  rowCode: { fontSize: 13, color: GRAY, fontWeight: '700' },
  empty: { textAlign: 'center', color: GRAY, padding: 20, fontSize: 13 },
});
