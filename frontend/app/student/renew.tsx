/**
 * /student/renew — the only place an expired student can go besides their
 * profile. Re-submits the student card photo + (optional) updated degree
 * level + university name; the backend then flips approvalStatus back to
 * PENDING and notifies every admin with APPROVE_STUDENTS, who later picks a
 * new graduation year and approves. Until that approval lands the student's
 * accountExpiresAt is still in the past and the rest of the app stays
 * locked.
 *
 * Backend: PUT /api/students/me/renew-academic
 *   Body: { studentCardUrl (required), degreeLevel?, universityName?, email? }
 *
 * The student card photo is uploaded directly to the Supabase
 * `student-cards` bucket — same approach as the business edit-profile uses
 * for the logo and the worker edit-profile uses for the avatar.
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { prettyAlert, type PrettyAlertKind } from '@/components/PrettyAlert';

const isWeb = Platform.OS === 'web';

/** Tiny popup helper — every bare `notify(msg)` site on this page now
 *  routes through the branded pink prettyAlert host. Title + kind are
 *  inferred from the message so the same call site can stand in for
 *  success / warning / error popups without restructuring each line. */
function notify(message: any, forceKind?: PrettyAlertKind) {
  const msg = String(message ?? '');
  const m = msg.toLowerCase();
  let kind: PrettyAlertKind = forceKind ?? 'info';
  let title = 'Notice';
  if (!forceKind) {
    if (m.includes('submitted') || m.includes('saved') || m.includes('success')) {
      kind = 'success'; title = 'Done';
    } else if (m.includes('upload failed') || m.includes('could not') || m.includes('fail')) {
      kind = 'error'; title = "Something went wrong";
    } else if (m.includes('please') || m.includes('must be') || m.includes('required')) {
      kind = 'warning'; title = 'Heads up';
    }
  }
  void prettyAlert({ title, message: msg, kind });
}

const DEGREE_OPTIONS = ['Bachelor', 'Master', 'PhD', 'Other'];

/** Format an ISO timestamp as "DD Mon YYYY" (e.g. "15 Sep 2026"). Returns
 *  null on bad input so callers can render a graceful placeholder. */
function formatEndDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function StudentRenewScreen() {
  const [studentCardUrl, setStudentCardUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [degreeLevel, setDegreeLevel] = useState('');
  const [universityName, setUniversityName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Account end date pulled from /api/students/me so we can show the
  // student EXACTLY when this renewal will take effect — was previously
  // a vague "your free year has ended" copy with no concrete date.
  const [accountExpiresAt, setAccountExpiresAt] = useState<string | null>(null);
  const [isExpired, setIsExpired] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch(`${API_BASE_URL}/api/students/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const me = await res.json();
        setAccountExpiresAt(me?.accountExpiresAt ?? null);
        setIsExpired(!!me?.isExpired);
      } catch {
        /* leave fallback copy on network failure */
      }
    })();
  }, []);

  const pickFile = async () => {
    if (isWeb) {
      fileInputRef.current?.click();
      return;
    }
    try {
      setUploading(true);
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) {
        Alert.alert('Sign in required', 'Please sign in again and retry.');
        return;
      }
      const { pickAndUploadImage } = await import('@/lib/nativeUpload');
      const url = await pickAndUploadImage({
        bucket: 'student-cards',
        userId,
        filenameTag: 'renewal',
      });
      if (url) setStudentCardUrl(url);
    } catch (err: any) {
      Alert.alert('Upload failed', err?.message ?? 'Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = async (e: any) => {
    const file: File | undefined = e?.target?.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      notify('Photo must be 8 MB or smaller.');
      return;
    }
    if (!file.type.startsWith('image/')) {
      notify('Photo must be a PNG or JPG image.');
      return;
    }
    try {
      setUploading(true);
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) {
        notify('Please sign in again and retry.');
        return;
      }
      const ext = file.name.match(/\.[a-zA-Z0-9]+$/)?.[0] ?? '.png';
      const path = `${userId}/${Date.now()}-renewal${ext}`;
      const buf = await file.arrayBuffer();
      const { error: upErr } = await supabase.storage
        .from('student-cards')
        .upload(path, new Uint8Array(buf), {
          contentType: file.type,
          upsert: false,
        });
      if (upErr) {
        notify('Upload failed: ' + (upErr.message || 'please try again.'));
        return;
      }
      const { data } = supabase.storage.from('student-cards').getPublicUrl(path);
      setStudentCardUrl(data.publicUrl);
    } catch (err: any) {
      notify(err?.message || 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const submit = async () => {
    if (!studentCardUrl.trim()) {
      notify('Please upload a fresh student card photo before submitting.');
      return;
    }
    try {
      setSubmitting(true);
      const token = await getAccessToken();
      if (!token) {
        notify('Please sign in again and retry.');
        return;
      }
      const body: Record<string, string | null> = {
        studentCardUrl: studentCardUrl.trim(),
      };
      if (degreeLevel.trim()) body.degreeLevel = degreeLevel.trim().toUpperCase();
      if (universityName.trim()) body.universityName = universityName.trim();

      const res = await fetch(`${API_BASE_URL}/api/students/me/renew-academic`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(text || `Submit failed (${res.status})`);
      }
      notify(
        "Renewal sent. We'll email you as soon as an admin approves it. " +
          'Until then your account stays locked.',
      );
      router.replace('/student/profile');
    } catch (err: any) {
      notify(err?.message || 'Could not submit renewal.');
    } finally {
      setSubmitting(false);
    }
  };

  const formattedEndDate = formatEndDate(accountExpiresAt);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.page}>
          <Pressable
            style={styles.backButton}
            onPress={() => router.back()}
          >
            <Ionicons name="chevron-back" size={22} color="#FF0A6C" />
          </Pressable>

          <Text style={styles.title}>
            {isExpired ? 'Renew your student account' : 'Heads up: what happens later'}
          </Text>

          {/* Golden information card — the page's centrepiece. Surfaces
              the account end date in big gold-bordered type so the
              student can plan around it. Two clear paths described
              below: reapply (re-verify the student card) or switch to
              a paid Other-user plan. */}
          <View style={styles.goldCard}>
            <View style={styles.goldHeaderRow}>
              <View style={styles.goldIconBox}>
                <Ionicons name="time-outline" size={18} color="#7A5800" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.goldEyebrow}>
                  {isExpired ? 'Your end date has passed' : 'Your student access ends on'}
                </Text>
                <Text style={styles.goldDate}>
                  {formattedEndDate ?? 'Loading…'}
                </Text>
              </View>
            </View>
            <View style={styles.goldDivider} />
            <Text style={styles.goldBody}>
              {isExpired
                ? "Your free student year is over. You can re-verify with a new student card photo below to get another year, or switch to a paid Other-user plan to keep working without a student card."
                : "Here's what will happen on that date: your free student access ends. You can either re-apply by submitting a fresh student card photo for another year of free access, or switch to a paid Other-user plan to keep using the app without a student card."}
            </Text>
            <View style={styles.goldPaths}>
              <View style={styles.goldPath}>
                <View style={styles.goldPathBullet}>
                  <Ionicons name="refresh" size={12} color="#7A5800" />
                </View>
                <Text style={styles.goldPathText}>
                  <Text style={styles.goldPathTitle}>Re-apply as a student.</Text>{' '}
                  Submit a fresh student card photo (below). An admin
                  verifies it and sets your new graduation year — that
                  becomes your new end date.
                </Text>
              </View>
              <View style={styles.goldPath}>
                <View style={styles.goldPathBullet}>
                  <Ionicons name="card-outline" size={12} color="#7A5800" />
                </View>
                <Text style={styles.goldPathText}>
                  <Text style={styles.goldPathTitle}>Switch to a paid plan.</Text>{' '}
                  Convert to an Other-user account from your profile and
                  pick a monthly or annual subscription — no student
                  card required.
                </Text>
              </View>
            </View>
          </View>

          {/* Re-apply form. ALWAYS rendered (so a student who plans
              ahead can submit slightly before the end date), but the
              page header copy + golden card change tone depending on
              whether the account is already past its expiry. */}
          <View style={styles.card}>
            <Text style={styles.label}>
              Student card photo <Text style={styles.required}>*</Text>
            </Text>
            <Text style={styles.hint}>
              PNG or JPG up to 8 MB. Make sure your name and the issue year
              are readable — the admin needs to verify both.
            </Text>

            <Pressable style={styles.uploadBox} onPress={pickFile}>
              {studentCardUrl ? (
                <Image
                  source={{ uri: studentCardUrl }}
                  style={styles.cardPreview}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.uploadIconBox}>
                  <Ionicons name="card-outline" size={36} color="#FF0A6C" />
                </View>
              )}
              {uploading ? (
                <ActivityIndicator color="#FF0A6C" />
              ) : (
                <Text style={styles.uploadText}>
                  {studentCardUrl
                    ? 'Tap to choose a different photo'
                    : 'Tap to upload your student card'}
                </Text>
              )}
            </Pressable>

            {isWeb ? (
              <input
                ref={fileInputRef as any}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
            ) : null}

            <Text style={styles.label}>Current degree level</Text>
            <Text style={styles.hint}>
              Optional — pick the degree you're working on now. Leave blank if
              it's the same as before.
            </Text>
            <View style={styles.optionsRow}>
              {DEGREE_OPTIONS.map((d) => (
                <Pressable
                  key={d}
                  style={[
                    styles.option,
                    degreeLevel === d && styles.optionActive,
                  ]}
                  onPress={() =>
                    setDegreeLevel((cur) => (cur === d ? '' : d))
                  }
                >
                  <Text
                    style={[
                      styles.optionText,
                      degreeLevel === d && styles.optionTextActive,
                    ]}
                  >
                    {d}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.label}>University name</Text>
            <Text style={styles.hint}>
              Optional — only if you transferred to a different university.
            </Text>
            <TextInput
              value={universityName}
              onChangeText={setUniversityName}
              placeholder="e.g. University of Tirana"
              placeholderTextColor="#9CA3AF"
              style={styles.input}
            />

            <Pressable
              style={[styles.submitButton, submitting && { opacity: 0.6 }]}
              onPress={submit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.submitText}>Submit for admin review</Text>
              )}
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFF7FB' },
  scroll: { paddingBottom: 100 },
  page: {
    width: '100%',
    maxWidth: isWeb ? 620 : undefined,
    alignSelf: 'center',
    paddingHorizontal: isWeb ? 32 : 16,
    paddingTop: 14,
  },
  backButton: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: '#EDEDF3',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: isWeb ? 28 : 22,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    color: '#6B7280',
    lineHeight: 19,
    marginBottom: 22,
  },
  // Brand-pink, bolder inline emphasis used to call out the account
  // end date inside the subtitle so the user's eye lands on it.
  subtitleBold: {
    color: '#FF0A6C',
    fontWeight: '900',
  },

  // ── Golden information card ─────────────────────────────────────
  // A warm-cream / gold-bordered card that's the visual centrepiece
  // of this page. Sets it apart from the pink chrome of the rest of
  // the app so the user knows this is a "heads-up, here's something
  // important about your account" surface. Two-path explanation
  // (re-apply OR switch to paid) is rendered inside.
  goldCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: '#F0C24B',
    padding: isWeb ? 22 : 16,
    marginBottom: 22,
    shadowColor: '#B88A14',
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  goldHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  goldIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#FDF1C8',
    borderWidth: 1,
    borderColor: '#F0C24B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  goldEyebrow: {
    color: '#8A6300',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  goldDate: {
    color: '#3F2D00',
    fontSize: isWeb ? 22 : 18,
    fontWeight: '900',
    marginTop: 2,
  },
  goldDivider: {
    height: 1,
    backgroundColor: '#F0C24B',
    opacity: 0.6,
    marginVertical: 12,
  },
  goldBody: {
    color: '#3F2D00',
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '700',
    marginBottom: 12,
  },
  goldPaths: {
    gap: 10,
  },
  goldPath: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  goldPathBullet: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FDF1C8',
    borderWidth: 1,
    borderColor: '#F0C24B',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  goldPathText: {
    flex: 1,
    color: '#3F2D00',
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
  },
  goldPathTitle: {
    fontWeight: '900',
    color: '#3F2D00',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  label: {
    fontSize: 13,
    fontWeight: '900',
    color: '#100525',
    marginTop: 6,
    marginBottom: 4,
  },
  required: { color: '#FF0A6C' },
  hint: {
    fontSize: 11.5,
    color: '#6B7280',
    lineHeight: 16,
    marginBottom: 8,
  },
  uploadBox: {
    minHeight: 160,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#FF0A6C',
    borderRadius: 14,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
    padding: 18,
    gap: 8,
  },
  uploadIconBox: {
    width: 64, height: 64, borderRadius: 32,
    backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: '#FFB3CF',
  },
  uploadText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 13,
    textAlign: 'center',
  },
  cardPreview: { width: 220, height: 140, borderRadius: 12 },
  optionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  option: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: '#F1F1F6',
  },
  optionActive: { backgroundColor: '#FF0A6C' },
  optionText: { fontSize: 12, color: '#555', fontWeight: '800' },
  optionTextActive: { color: '#FFFFFF' },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 14,
    color: '#100525',
    backgroundColor: '#FFF7FB',
    marginBottom: 18,
  },
  submitButton: {
    height: 50,
    borderRadius: 14,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },
});
