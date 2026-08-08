/**
 * ReportScreen — shared "report this user" form used by /student/report,
 * /other-user/report and /business/report. Reads the target from the URL
 * query string (reportedUserId + reportedUserType) and POSTs the report
 * to /api/reports.
 *
 * Redesign notes (matches the rest of the app):
 *   • Pink page wash (#FFF7FB) — same as every other authenticated page.
 *   • A top row with the back button SIDE-BY-SIDE with the pink "Report
 *     user" chip — the previous design stacked the back arrow above the
 *     title on its own row, which looked off compared to /business/jobs/
 *     post, /business/profile, /business/search/[id] etc. where the chip
 *     and back button always share row 1.
 *   • A single white section card with a pink-icon section header, the
 *     reason list and the optional description textarea — matches the
 *     Section pattern from post.tsx exactly.
 *   • Wider container on web (maxWidth 920) so the page doesn't feel
 *     cramped in the middle on desktop, and respects the column layout
 *     of the rest of the app.
 *
 * The form works identically on web and mobile.
 */
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { prettyAlert } from '@/components/PrettyAlert';
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';
const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

const REASONS = [
  { value: 'inappropriate_behavior', label: 'Inappropriate behavior' },
  { value: 'fraud', label: 'Fraud / Scam' },
  { value: 'spam', label: 'Spam' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'fake_account', label: 'Fake account' },
  { value: 'other', label: 'Other' },
] as const;

export default function ReportScreen() {
  const params = useLocalSearchParams<{
    reportedUserId?: string;
    reportedUserType?: string;
  }>();
  const [reason, setReason] = useState<string>(REASONS[0].value);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!params.reportedUserId || !params.reportedUserType) {
      prettyAlert({
        title: 'Missing target',
        message: 'We couldn\'t determine who you\'re reporting. Please reopen this page from the profile.',
        kind: 'warning',
      });
      return;
    }
    try {
      setSubmitting(true);
      const token = await getAccessToken();
      if (!token) {
        await prettyAlert({
          title: 'Sign in required',
          message: 'Please sign in to submit a report.',
          kind: 'warning',
        });
        router.replace('/auth/sign-in');
        return;
      }
      const res = await fetch(`${API_BASE_URL}/api/reports`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reportedUserId: params.reportedUserId,
          reportedUserType: params.reportedUserType,
          reason,
          description: description || null,
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let detail = `HTTP ${res.status}`;
        try {
          detail = JSON.parse(text)?.message || detail;
        } catch {
          if (text) detail = text;
        }
        prettyAlert({
          title: 'Could not submit report',
          message: detail,
          kind: 'error',
        });
        return;
      }
      await prettyAlert({
        title: 'Report submitted',
        message: "Thanks — our team will review this and act on it.",
        kind: 'success',
      });
      router.back();
    } catch (err: any) {
      prettyAlert({
        title: 'Could not submit',
        message: err?.message || 'Something went wrong.',
        kind: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        {/* TOP ROW — back button + pink chip on the same line, matching
            the post-job page and every profile page in the app. */}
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
            <Ionicons name="flag-outline" size={12} color={PINK} />
            <Text style={styles.headerChipText}>Report user</Text>
          </View>
        </View>

        <Text style={styles.title}>Report a user</Text>
        <Text style={styles.titleSubtitle}>
          Help us keep SkillBridge safe. Tell us what's wrong with this
          account — reports are reviewed by our trust &amp; safety team.
        </Text>

        {/* Single pink-bordered section card holding the form — same
            Section visual language as post.tsx. */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionIconBox}>
              <Ionicons name="alert-circle-outline" size={15} color={PINK} />
            </View>
            <Text style={styles.sectionTitle}>What happened?</Text>
          </View>

          <Text style={styles.fieldLabel}>
            Reason <Text style={styles.required}>*</Text>
          </Text>
          <View style={styles.reasonList}>
            {REASONS.map((r) => {
              const active = reason === r.value;
              return (
                <Pressable
                  key={r.value}
                  style={[styles.reason, active && styles.reasonActive]}
                  onPress={() => setReason(r.value)}
                >
                  <Ionicons
                    name={active ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={active ? PINK : '#9CA3AF'}
                  />
                  <Text
                    style={[styles.reasonText, active && styles.reasonTextActive]}
                  >
                    {r.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.fieldLabel}>Details (optional)</Text>
          <Text style={styles.fieldHint}>
            Up to 2000 characters. Specific examples help our team act faster.
          </Text>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder="What happened? Be as specific as you can."
            placeholderTextColor="#9CA3AF"
            multiline
            numberOfLines={5}
            maxLength={2000}
            style={styles.textArea}
            editable={!submitting}
          />
          <Text style={styles.charCount}>{description.length} / 2000</Text>
        </View>

        {/* Action row — Cancel + Submit, same shape as post.tsx so the
            page reads as part of the same family. */}
        <View style={styles.buttonRow}>
          <Pressable
            style={styles.cancelButton}
            onPress={() => router.back()}
            disabled={submitting}
          >
            <Ionicons name="chevron-back" size={14} color={PINK} />
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>

          <Pressable
            style={[styles.submitButton, submitting && styles.disabledButton]}
            onPress={submit}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="flag" size={14} color="#FFFFFF" />
                <Text style={styles.submitText}>Submit report</Text>
              </>
            )}
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  content: {
    padding: isWeb ? 24 : 14,
    paddingBottom: 80,
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 920,
    backgroundColor: 'transparent',
    padding: 0,
    gap: 14,
  },
  // Top row — back + chip on one line.
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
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
  headerChipText: { color: PINK, fontWeight: '900', fontSize: 11 },
  title: {
    fontSize: isWeb ? 26 : 22,
    fontWeight: '900',
    color: '#100525',
    marginTop: 4,
  },
  titleSubtitle: {
    fontSize: 12.5,
    color: '#6B7280',
    fontWeight: '600',
    lineHeight: 17,
    marginBottom: 6,
  },
  // Pink-bordered section card.
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 22 : 14,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    shadowColor: PINK,
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#FFE9F2',
  },
  sectionIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#FFE4EE',
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 14, fontWeight: '900', color: '#100525' },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#100525',
    marginTop: 6,
    marginBottom: 4,
  },
  fieldHint: {
    fontSize: 11.5,
    color: '#6B7280',
    lineHeight: 16,
    marginTop: -2,
    marginBottom: 6,
  },
  required: { color: PINK, fontWeight: '900' },
  // Reason list — pinkified version of the old design. Each row gets
  // a slightly heavier outline + pink fill when selected so the choice
  // is unambiguous on both web and mobile.
  reasonList: { gap: 8, marginBottom: 14 },
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FAFAFD',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  reasonActive: {
    backgroundColor: PINK_LIGHT,
    borderColor: PINK,
    borderWidth: 1.5,
  },
  reasonText: { fontSize: 13, color: '#374151', fontWeight: '700' },
  reasonTextActive: { color: PINK, fontWeight: '900' },
  textArea: {
    backgroundColor: '#FAFAFD',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
    padding: 14,
    fontSize: 13,
    color: '#100525',
    minHeight: 110,
    textAlignVertical: 'top',
    marginBottom: 4,
    outlineStyle: 'none' as any,
  },
  charCount: {
    alignSelf: 'flex-end',
    fontSize: 11,
    color: '#9CA3AF',
    fontWeight: '700',
  },
  // Step nav row — Cancel + Submit, same shape as post.tsx.
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    padding: 12,
  },
  cancelButton: {
    flex: 1,
    flexBasis: '48%',
    height: 42,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: PINK,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  cancelText: { color: PINK, fontWeight: '900', fontSize: 13 },
  submitButton: {
    flex: 1,
    flexBasis: '48%',
    height: 42,
    borderRadius: 12,
    backgroundColor: PINK,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  submitText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },
  disabledButton: { opacity: 0.7 },
});
