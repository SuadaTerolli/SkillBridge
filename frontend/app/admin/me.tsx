/**
 * /admin/me — every admin's own profile.
 *
 * The admin can update: email, first name, last name, phone, avatar URL,
 * password. They CANNOT change their own permissions — that's controlled by
 * other admins with MANAGE_ADMIN_PERMISSIONS.
 *
 * Backend: PUT /api/admin/admins/me (UpdateMyAdminProfileRequest).
 * Password change: standard Supabase signInWithPassword to verify current,
 * then supabase.auth.updateUser({ password }) — same pattern as student /
 * business edit-profile.
 */

import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAdminPopup } from '@/components/AdminPopup';
import PhoneField from '@/components/PhoneField';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { useAdminAuth } from '@/lib/adminAuth';
import { supabase } from '@/lib/supabase';
import { checkPassword } from '@/lib/validation';

const isWeb = Platform.OS === 'web';

// Albania is the default phone-prefix country — the app's primary market.
// PhoneField needs ISO alpha-2 + calling code; both come from the COUNTRIES
// list elsewhere in the codebase but we hard-code them here so the admin
// doesn't have to interact with a country picker just to edit a phone.
const DEFAULT_COUNTRY_CODE = 'AL';
const DEFAULT_CALLING_CODE = '355';

export default function AdminMyProfileScreen() {
  const { me, loading, reload } = useAdminAuth();

  // Email + first/last name are display-only — the admin can't edit their
  // own identity. They CAN change phone, password, and avatar.
  const [phoneDigits, setPhoneDigits] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);

  const [avatarUploading, setAvatarUploading] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // Single popup hook shared by every success/error path on this screen —
  // replaces the previous native alert() calls. The `element` is mounted
  // once at the bottom of the JSX.
  const popup = useAdminPopup();

  // Seed the form once the admin profile has loaded. Phone arrives as a
  // full international string ("+35569…") or null; PhoneField wants just
  // the local digits, so we strip the +355 prefix when seeding.
  useEffect(() => {
    if (!me) return;
    setAvatarUrl(me.avatarUrl ?? '');
    const fullPhone = me.phone ?? '';
    if (fullPhone.startsWith(`+${DEFAULT_CALLING_CODE}`)) {
      setPhoneDigits(fullPhone.slice(DEFAULT_CALLING_CODE.length + 1));
    } else if (fullPhone.startsWith('+')) {
      // Some other prefix — pass through unchanged, the user can re-enter
      // if they want it cleaned up.
      setPhoneDigits(fullPhone);
    } else {
      setPhoneDigits(fullPhone);
    }
  }, [me]);

  const onPickAvatar = async () => {
    if (isWeb) {
      avatarInputRef.current?.click();
      return;
    }
    // Native flow: pick an image, then upload through the backend proxy
    // (same reason as the web path — direct Supabase storage uploads are
    // blocked by the bucket's RLS policy for the admin user).
    try {
      setAvatarUploading(true);
      const token = await getAccessToken();
      if (!token) {
        popup.show({
          variant: 'error',
          title: 'Sign in required',
          message: 'Please sign in again and try once more.',
        });
        return;
      }
      const ImagePicker = await import('expo-image-picker');
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        popup.show({
          variant: 'error',
          title: 'Permission required',
          message: 'Allow photo access in settings, then try again.',
        });
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: (ImagePicker as any).MediaTypeOptions?.Images ?? 'images',
        base64: false,
        quality: 0.85,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }
      const asset = result.assets[0];
      // React Native's FormData accepts the { uri, name, type } shape on
      // native — the underlying multipart encoder streams the file from disk
      // without us having to load it into memory.
      const formData = new FormData();
      const mimeType = asset.mimeType ?? 'image/jpeg';
      const extMatch = asset.uri.match(/\.[a-zA-Z0-9]+$/);
      const name = `avatar${extMatch ? extMatch[0] : '.jpg'}`;
      formData.append('file', {
        uri: asset.uri,
        name,
        type: mimeType,
      } as any);

      const res = await fetch(`${API_BASE_URL}/api/uploads/avatars`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let detail = `HTTP ${res.status}`;
        try {
          const parsed = JSON.parse(text);
          detail = parsed?.message || parsed?.error || detail;
        } catch {
          if (text) detail = text;
        }
        popup.show({
          variant: 'error',
          title: 'Upload failed',
          message: detail,
        });
        return;
      }
      const json: { url?: string } = await res.json();
      if (json?.url) setAvatarUrl(json.url);
    } catch (err: any) {
      popup.show({
        variant: 'error',
        title: 'Upload failed',
        message: err?.message ?? 'Please try again.',
      });
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleAvatarChange = async (e: any) => {
    const file: File | undefined = e?.target?.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      popup.show({
        variant: 'error',
        title: 'Image too large',
        message: 'Avatar must be 8 MB or smaller.',
      });
      return;
    }
    if (!file.type.startsWith('image/')) {
      popup.show({
        variant: 'error',
        title: 'Unsupported file',
        message: 'Avatar must be a PNG or JPG image.',
      });
      return;
    }
    try {
      setAvatarUploading(true);
      // Upload via the backend proxy at POST /api/uploads/avatars rather
      // than calling Supabase storage directly. The proxy authenticates the
      // admin with their JWT but writes to storage using the service-role
      // key — which sidesteps the bucket's row-level-security policy that
      // was blocking direct browser uploads. This also matches the path
      // pattern the rest of the app uses.
      const token = await getAccessToken();
      if (!token) {
        popup.show({
          variant: 'error',
          title: 'Sign in required',
          message: 'Please sign in again and try once more.',
        });
        return;
      }
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(`${API_BASE_URL}/api/uploads/avatars`, {
        method: 'POST',
        headers: {
          // NOTE: do NOT set Content-Type — the browser must add the
          // multipart boundary string for us.
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let detail = `HTTP ${res.status}`;
        try {
          const parsed = JSON.parse(text);
          detail = parsed?.message || parsed?.error || detail;
        } catch {
          if (text) detail = text;
        }
        popup.show({
          variant: 'error',
          title: 'Upload failed',
          message: detail,
        });
        return;
      }
      const json: { url?: string } = await res.json();
      if (!json?.url) {
        popup.show({
          variant: 'error',
          title: 'Upload incomplete',
          message: 'The server accepted the file but did not return a URL.',
        });
        return;
      }
      setAvatarUrl(json.url);
    } catch (err: any) {
      popup.show({
        variant: 'error',
        title: 'Upload failed',
        message: err?.message || 'Please try again.',
      });
    } finally {
      setAvatarUploading(false);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const save = async () => {
    // Identity fields (email, first/last name) are NOT editable here — we
    // only send phone + avatar to the backend. Pure local validation: a
    // blank phone is allowed (the admin can clear it), but if filled it
    // must be digits only.
    if (phoneDigits.trim() && !/^[\d\s]+$/.test(phoneDigits.trim())) {
      popup.show({
        variant: 'error',
        title: 'Invalid phone',
        message: 'Phone must contain digits only — the country prefix is added automatically.',
      });
      return;
    }
    const fullPhone = phoneDigits.trim()
      ? `+${DEFAULT_CALLING_CODE}${phoneDigits.replace(/\s/g, '')}`
      : '';
    try {
      setSaving(true);
      const token = await getAccessToken();
      if (!token) throw new Error('Not signed in');
      const res = await fetch(`${API_BASE_URL}/api/admin/admins/me`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          // Email / firstName / lastName intentionally omitted — the
          // backend updateMyProfile only overwrites fields the request
          // includes, so leaving them out preserves the existing values.
          phone: fullPhone,
          avatarUrl: avatarUrl.trim(),
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(text || `Save failed (${res.status})`);
      }
      // Reload the admin profile in the background — the popup confirms
      // the save visually so the user doesn't have to wait on the refetch.
      reload();
      popup.show({
        variant: 'success',
        title: 'Profile updated',
        message: 'Your changes have been saved.',
      });
    } catch (err: any) {
      popup.show({
        variant: 'error',
        title: 'Save failed',
        message: err?.message || 'Could not save profile. Please try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading || !me) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#FF0A6C" />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title}>My Profile</Text>
      <Text style={styles.subtitle}>
        Update your details. Your permissions can only be changed by another
        admin with the Manage Admin Permissions permission.
      </Text>

      <View style={styles.card}>
        <Pressable style={styles.avatarArea} onPress={onPickAvatar}>
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatar} />
          ) : (
            <View style={styles.avatarFallback}>
              <Ionicons name="person-outline" size={36} color="#FFFFFF" />
            </View>
          )}
          {avatarUploading ? (
            <ActivityIndicator color="#FF0A6C" />
          ) : (
            <Text style={styles.changePhoto}>
              {avatarUrl ? 'Tap to change photo' : 'Tap to upload photo'}
            </Text>
          )}
          <Text style={styles.hint}>PNG or JPG, up to 8 MB.</Text>
        </Pressable>

        {isWeb ? (
          <input
            ref={avatarInputRef as any}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handleAvatarChange}
          />
        ) : null}

        {/* Email / Name / Surname — display only. The admin can't change
            these from their own profile (would require an audit trail + a
            super-admin path which we don't have yet). */}
        {/* One global "locked" hint at the top of the read-only group
            instead of repeating the same sentence under every field. */}
        <Text style={styles.lockedGroupHint}>
          Locked — contact another admin if this needs to change.
        </Text>

        <ReadOnlyField label="Email" value={me.email} />
        <ReadOnlyField label="First Name" value={me.firstName} />
        <ReadOnlyField label="Last Name" value={me.lastName} />

        {/* Phone — uses the same PhoneField + libphonenumber-js validation
            that signup uses, defaulting to Albania (+355). Saving combines
            "+355" with the digits the admin typed. */}
        <PhoneField
          label="Phone"
          hint="Albanian number — we'll add the +355 prefix automatically."
          countryCode={DEFAULT_COUNTRY_CODE}
          callingCode={DEFAULT_CALLING_CODE}
          value={phoneDigits}
          onChange={setPhoneDigits}
        />

        <View style={styles.permissionsBox}>
          <Text style={styles.permissionsTitle}>Your permissions</Text>
          <Text style={styles.hint}>
            Read-only — you can't change your own permissions. Permissions are
            granted by other admins through Users → Admins → the relevant
            admin → Manage Permissions.
          </Text>
          <View style={styles.permissionsList}>
            {me.permissions.map((p) => (
              <View key={p} style={styles.permPill}>
                <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                <Text style={styles.permPillText}>{prettyPermission(p)}</Text>
              </View>
            ))}
            {me.permissions.length === 0 ? (
              <Text style={styles.hint}>
                You don't currently have any permissions.
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.buttonGrid}>
          <Pressable
            style={[styles.gridSave, saving && { opacity: 0.6 }]}
            onPress={save}
            disabled={saving}
          >
            <Text style={styles.gridSaveText}>
              {saving ? 'Saving…' : 'Save Changes'}
            </Text>
          </Pressable>

          <Pressable
            style={styles.gridOutline}
            onPress={() => setPwModalOpen(true)}
          >
            <Text style={styles.gridOutlineText}>Change Password</Text>
          </Pressable>
        </View>
      </View>

      <ChangePasswordModal
        visible={pwModalOpen}
        onClose={() => setPwModalOpen(false)}
        onResult={(ok, msg) =>
          popup.show(
            ok
              ? {
                  variant: 'success',
                  title: 'Password updated',
                  message: msg ?? 'Use your new password next time you sign in.',
                }
              : {
                  variant: 'error',
                  title: 'Could not update password',
                  message: msg ?? 'Please try again.',
                },
          )
        }
      />

      {/* Designed popups — replaces native alert() for every success and
          error path on this screen. The hook keeps state for us; we just
          mount the rendered element once. */}
      {popup.element}
    </ScrollView>
  );
}

/**
 * Display-only "field" used on this page for email / first name / last
 * name — the admin can see them but can't edit them, with a clear hint
 * saying why. Styled like the editable fields so the page feels
 * consistent, just disabled.
 */
function ReadOnlyField({ label, value }: { label: string; value: string }) {
  // The "Locked …" hint is rendered once at the top of the locked-fields
  // group (see the JSX in the screen). Each ReadOnlyField just shows the
  // label + value so the page doesn't repeat the same hint three times.
  return (
    <View style={styles.fieldBlock}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={[styles.input, styles.lockedInput]}>
        <Text style={styles.lockedValue}>{value || '—'}</Text>
      </View>
    </View>
  );
}

function Field({
  label,
  hint,
  required,
  ...inputProps
}: {
  label: string;
  hint?: string;
  required?: boolean;
} & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.fieldBlock}>
      <Text style={styles.fieldLabel}>
        {label} {required ? <Text style={styles.required}>*</Text> : null}
      </Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <TextInput
        placeholderTextColor="#9CA3AF"
        style={styles.input}
        {...inputProps}
      />
    </View>
  );
}

function ChangePasswordModal({
  visible,
  onClose,
  onResult,
}: {
  visible: boolean;
  onClose: () => void;
  /** Reports success/failure back to the parent so the parent can decide
   *  how to display the result (popup, toast, navigate, etc.). The modal
   *  no longer fires native alerts. */
  onResult: (ok: boolean, message?: string) => void;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  // Inline error rendered inside the modal — used for "passwords don't
  // match" and similar pre-flight validation so the modal doesn't have to
  // close before the user sees what's wrong.
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (busy) return;
    setCurrent('');
    setNext('');
    setConfirm('');
    setError(null);
    onClose();
  };

  const submit = async () => {
    setError(null);
    const pwErr = checkPassword(next);
    if (pwErr) { setError(pwErr); return; }
    if (next !== confirm) { setError("Passwords don't match."); return; }
    if (next === current) {
      setError('New password must be different from the current one.');
      return;
    }
    try {
      setBusy(true);
      const { data: { session } } = await supabase.auth.getSession();
      const email = session?.user?.email;
      if (!email) {
        close();
        onResult(false, 'Please sign in again and retry.');
        return;
      }
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email,
        password: current,
      });
      if (signInErr) {
        setError('Current password is incorrect.');
        return;
      }
      const { error: updateErr } = await supabase.auth.updateUser({
        password: next,
      });
      if (updateErr) {
        setError(updateErr.message || 'Could not update password.');
        return;
      }
      close();
      onResult(true);
    } catch (err: any) {
      close();
      onResult(false, err?.message || 'Could not update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={close}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.modalTitle}>Change Password</Text>
          <TextInput
            placeholder="Current password"
            placeholderTextColor="#9CA3AF"
            value={current}
            onChangeText={setCurrent}
            secureTextEntry
            style={styles.modalInput}
            editable={!busy}
          />
          <TextInput
            placeholder="New password"
            placeholderTextColor="#9CA3AF"
            value={next}
            onChangeText={setNext}
            secureTextEntry
            style={styles.modalInput}
            editable={!busy}
          />
          <TextInput
            placeholder="Confirm new password"
            placeholderTextColor="#9CA3AF"
            value={confirm}
            onChangeText={setConfirm}
            secureTextEntry
            style={styles.modalInput}
            editable={!busy}
          />

          {/* Inline error pill — pre-flight validation failures (mismatch,
              too short, same as current). Network/auth failures close the
              modal and surface through the parent's popup instead. */}
          {error ? (
            <View style={styles.modalError}>
              <Ionicons name="alert-circle-outline" size={16} color="#DC2626" />
              <Text style={styles.modalErrorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.modalButtons}>
            <Pressable style={styles.modalCancel} onPress={close} disabled={busy}>
              <Text style={styles.modalCancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.modalConfirm, busy && { opacity: 0.6 }]}
              onPress={submit}
              disabled={busy}
            >
              <Text style={styles.modalConfirmText}>
                {busy ? 'Updating…' : 'Update'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function prettyPermission(p: string) {
  return p
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFF7FB' },
  content: { padding: isWeb ? 32 : 18, paddingBottom: 120 },
  center: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#FFF7FB',
  },
  title: {
    fontSize: isWeb ? 30 : 26,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    color: '#7A7A8C',
    fontWeight: '700',
    marginBottom: 20,
    // Was 640 — bumped so the line spans the wider card instead of
    // wrapping after a few words.
    maxWidth: 900,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: isWeb ? 32 : 18,
    borderWidth: 1,
    borderColor: '#ECECF2',
    // Wide layout for desktop — the previous 800/1100 cap looked like a
    // narrow column on the new wider admin sidebar layout. Let the card
    // fill the available content width up to ~1400px so the form actually
    // uses the screen.
    maxWidth: isWeb ? 1400 : undefined,
    width: '100%',
    alignSelf: 'center',
  },
  avatarArea: {
    alignItems: 'center',
    marginBottom: 18,
  },
  avatar: {
    width: 96, height: 96, borderRadius: 48, marginBottom: 8,
  },
  avatarFallback: {
    width: 96, height: 96, borderRadius: 48,
    backgroundColor: '#FF0A6C',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 8,
  },
  changePhoto: { color: '#FF0A6C', fontWeight: '900', fontSize: 13 },
  hint: {
    fontSize: 11.5, color: '#6B7280', lineHeight: 16,
    textAlign: 'center', marginTop: 4,
  },
  fieldBlock: { marginBottom: 10 },
  fieldLabel: {
    fontSize: 13, fontWeight: '900', color: '#100525',
    marginBottom: 4,
  },
  required: { color: '#FF0A6C', fontWeight: '900' },
  input: {
    height: 48,
    backgroundColor: '#FFF7FB',
    borderWidth: 1, borderColor: '#ECECF2', borderRadius: 12,
    paddingHorizontal: 14, fontSize: 14, color: '#100525',
  },
  lockedInput: {
    justifyContent: 'center',
    backgroundColor: '#F1F1F6',
    borderColor: '#E1E1EA',
  },
  lockedValue: {
    color: '#6B7280',
    fontSize: 14,
    fontWeight: '700',
  },
  lockedGroupHint: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '700',
    fontStyle: 'italic',
    marginBottom: 12,
  },
  // Pulled away from the phone field above with a much larger
  // marginTop so the "Your permissions" block reads as its own
  // section instead of bumping into the previous container. The
  // user explicitly asked for more breathing room here on mobile.
  // Tighter inner padding + a deeper background + light pink
  // contour matches the other "extra info" callouts in the app.
  permissionsBox: {
    marginTop: 28,
    padding: 16,
    backgroundColor: '#FFF7FB',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FFE9F2',
  },
  permissionsTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 6,
  },
  permissionsList: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10,
  },
  permPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FF0A6C',
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: 999,
  },
  permPillText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' },
  buttonGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 18,
  },
  gridSave: {
    flex: 1, minWidth: 160, height: 48, borderRadius: 14,
    backgroundColor: '#FF0A6C',
    alignItems: 'center', justifyContent: 'center',
  },
  gridSaveText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  gridOutline: {
    flex: 1, minWidth: 160, height: 48, borderRadius: 14,
    borderWidth: 1.5, borderColor: '#FF0A6C', backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  gridOutlineText: { color: '#FF0A6C', fontSize: 13, fontWeight: '900' },
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(16,5,37,0.45)',
    alignItems: 'center', justifyContent: 'center', padding: 18,
  },
  modalBox: {
    width: '100%', maxWidth: 420, backgroundColor: '#FFFFFF',
    borderRadius: 18, padding: 20,
  },
  modalTitle: {
    fontSize: 18, fontWeight: '900', color: '#100525', marginBottom: 14,
  },
  modalInput: {
    height: 46, backgroundColor: '#FFF7FB',
    borderWidth: 1, borderColor: '#ECECF2', borderRadius: 12,
    paddingHorizontal: 14, fontSize: 13, color: '#100525',
    marginBottom: 10,
  },
  modalError: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
    marginTop: -2,
  },
  modalErrorText: {
    flex: 1,
    color: '#B91C1C',
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  modalButtons: { flexDirection: 'row', gap: 10, marginTop: 6 },
  modalCancel: {
    flex: 1, height: 44, borderRadius: 12,
    backgroundColor: '#F3F4F6',
    alignItems: 'center', justifyContent: 'center',
  },
  modalCancelText: { color: '#7A7A8C', fontWeight: '900', fontSize: 13 },
  modalConfirm: {
    flex: 1, height: 44, borderRadius: 12,
    backgroundColor: '#FF0A6C',
    alignItems: 'center', justifyContent: 'center',
  },
  modalConfirmText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },
});
