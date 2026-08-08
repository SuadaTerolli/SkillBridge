/**
 * DateOfBirthField — text input + tappable calendar icon that pops a tiny
 * month/year/day grid. Same UX the signup form uses, extracted here so
 * every "Date of Birth" field in the app looks and behaves the same way.
 *
 * Value contract: the field both reads and writes the string
 *   "DD/MM/YYYY"
 * which is the format the backend validator expects (with a YYYY-MM-DD
 * conversion happening in the form's save handler). Callers pass `value`
 * already formatted that way; if the underlying data is ISO ("YYYY-MM-DD")
 * they need to convert before passing it in (see lib/validation `dobToIso`
 * for the reverse direction).
 */

import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextStyle,
  View,
} from 'react-native';

const PINK = '#FF0062';
const FONT = 'NexaXBold';

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

type Props = {
  label: string;
  /** Pre-filled value in DD/MM/YYYY format. Empty string for "not set". */
  value: string;
  /** Called every time the user types or picks a date. The new value is
   *  always in DD/MM/YYYY (with zero-padded day/month) once the user
   *  finishes the calendar pick — typed-in values pass through verbatim. */
  onChangeText: (text: string) => void;
  /** Greyed-out placeholder. Defaults to "DD/MM/YYYY". */
  placeholder?: string;
  /** Optional hint shown below the label (e.g. "Format DD/MM/YYYY"). */
  hint?: string;
  /** Initial year shown when the calendar is opened with no value yet.
   *  Defaults to 18 years before today, which is a sensible birthday
   *  starting point. */
  defaultYear?: number;
  /** Override the label / hint typography from the call-site so this
   *  component matches the host form's other inputs (e.g. the
   *  edit-profile pages use a 10px uppercase muted label). */
  labelStyle?: StyleProp<TextStyle>;
  hintStyle?: StyleProp<TextStyle>;
};

export default function DateOfBirthField({
  label,
  value,
  onChangeText,
  placeholder = 'DD/MM/YYYY',
  hint,
  defaultYear,
  labelStyle,
  hintStyle,
}: Props) {
  const initialYear = useMemo(
    () => String(defaultYear ?? new Date().getFullYear() - 18),
    [defaultYear],
  );

  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(new Date().getMonth());
  const [year, setYear] = useState(initialYear);

  const selectedYear = Number(year) || Number(initialYear);
  const daysInMonth = new Date(selectedYear, month + 1, 0).getDate();
  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  const selectDay = (day: number) => {
    const dd = String(day).padStart(2, '0');
    const mm = String(month + 1).padStart(2, '0');
    onChangeText(`${dd}/${mm}/${selectedYear}`);
    setOpen(false);
  };

  return (
    <View style={styles.field}>
      <Text style={[styles.label, labelStyle]}>{label}</Text>
      {hint ? <Text style={[styles.hint, hintStyle]}>{hint}</Text> : null}

      <View style={styles.dobInputBox}>
        <TextInput
          style={styles.dobInput}
          placeholder={placeholder}
          placeholderTextColor="#A0A4B0"
          value={value}
          onChangeText={onChangeText}
          keyboardType="numeric"
        />
        <Pressable onPress={() => setOpen(!open)}>
          <Ionicons name="calendar-outline" size={20} color={PINK} />
        </Pressable>
      </View>

      {open && (
        <View style={styles.miniCalendar}>
          <View style={styles.calendarTop}>
            <View style={styles.monthsRow}>
              {MONTHS.map((item, index) => (
                <Pressable
                  key={item}
                  style={[
                    styles.smallMonth,
                    month === index && styles.activeSmallMonth,
                  ]}
                  onPress={() => setMonth(index)}
                >
                  <Text
                    style={[
                      styles.smallMonthText,
                      month === index && styles.activeSmallMonthText,
                    ]}
                  >
                    {item}
                  </Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              style={styles.smallYearInput}
              value={year}
              onChangeText={setYear}
              keyboardType="numeric"
              maxLength={4}
            />
          </View>

          <View style={styles.smallDaysGrid}>
            {days.map((day) => (
              <Pressable
                key={day}
                style={styles.smallDay}
                onPress={() => selectDay(day)}
              >
                <Text style={styles.smallDayText}>{day}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { width: '100%', marginBottom: 14 },
  label: {
    fontSize: 13, fontWeight: '700',
    color: '#111827', marginBottom: 6,
  },
  hint: {
    fontSize: 11.5, color: '#6B7280',
    marginBottom: 6, lineHeight: 16,
  },
  dobInputBox: {
    height: 46,
    borderWidth: 1, borderColor: '#E1E4EA', borderRadius: 11,
    paddingHorizontal: 12,
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  dobInput: {
    flex: 1, fontSize: 14, color: '#111827', fontFamily: FONT,
    outlineStyle: 'none' as any,
  },
  // Cap the calendar width so it doesn't stretch across the whole form
  // container — used to feel huge with empty space inside; now it's a
  // compact pop-out that sits flush against the left edge of the field.
  miniCalendar: {
    marginTop: 6,
    padding: 8,
    width: 268,
    maxWidth: '100%',
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    // Light drop shadow so the calendar reads as a pop-over instead of an
    // inline block, matching what users expect from date-picker UI.
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  calendarTop: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6,
  },
  // 4 columns × 3 rows so the months fit on a single tight block without
  // wrap gaps that made the calendar look oversized.
  monthsRow: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 3,
  },
  smallMonth: {
    width: 36,
    height: 20,
    borderRadius: 5,
    borderWidth: 1, borderColor: '#E1E4EA',
    alignItems: 'center', justifyContent: 'center',
  },
  activeSmallMonth: { backgroundColor: PINK, borderColor: PINK },
  smallMonthText: {
    fontSize: 9.5, fontFamily: FONT, color: '#111827', fontWeight: '700',
  },
  activeSmallMonthText: { color: '#FFFFFF' },
  smallYearInput: {
    width: 50, height: 24,
    borderWidth: 1, borderColor: '#E1E4EA', borderRadius: 6,
    textAlign: 'center', fontSize: 11, fontFamily: FONT,
    fontWeight: '700', color: '#111827',
  },
  smallDaysGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  smallDay: {
    width: '14.28%', height: 24,
    alignItems: 'center', justifyContent: 'center',
  },
  smallDayText: { fontSize: 11, fontFamily: FONT, color: '#111827' },
});
