import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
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
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { RequireAdminPermission } from '@/lib/adminAuth';
import { capitalizeName } from '@/lib/validation';

const isWeb = Platform.OS === 'web';

// Backend enum names (uppercase) — must match com.skillbridge.model.AdminPermission
type Permission =
  | 'APPROVE_STUDENTS'
  | 'MANAGE_REPORTS'
  | 'DELETE_ACCOUNTS'
  | 'VIEW_STATISTICS'
  | 'ADD_ADMINS'
  | 'REMOVE_ADMINS'
  | 'MANAGE_ADMIN_PERMISSIONS'
  | 'MANAGE_SKILLS';

type AdminRow = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl?: string | null;
  addedAt: string;
  addedByName?: string | null;
  addedByEmail?: string | null;
  isSuperAdmin: boolean;
  permissions: Permission[];
};

const permissionOptions: { key: Permission; label: string }[] = [
  { key: 'APPROVE_STUDENTS', label: 'Approve / Reject Students' },
  { key: 'MANAGE_REPORTS', label: 'Manage Reports' },
  { key: 'MANAGE_SKILLS', label: 'Manage Skills' },
  { key: 'DELETE_ACCOUNTS', label: 'Delete User Accounts' },
  { key: 'VIEW_STATISTICS', label: 'View Statistics' },
  { key: 'ADD_ADMINS', label: 'Add Admins' },
  { key: 'REMOVE_ADMINS', label: 'Remove Admins' },
  { key: 'MANAGE_ADMIN_PERMISSIONS', label: 'Manage Admin Permissions' },
];

async function authedFetch(path: string, init?: RequestInit) {
  const token = await getAccessToken();
  if (!token) throw new Error('Not signed in');
  return fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init?.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
}

async function getAdmins(): Promise<AdminRow[]> {
  try {
    const res = await authedFetch('/api/admin/admins');
    if (!res.ok) return [];
    const rows = await res.json();
    return (Array.isArray(rows) ? rows : []).map((r: any) => ({
      id: r.id,
      firstName: r.firstName ?? '',
      lastName: r.lastName ?? '',
      email: r.email ?? '',
      avatarUrl: r.avatarUrl ?? null,
      addedAt: r.addedAt ?? '',
      addedByName: r.addedByName ?? null,
      addedByEmail: r.addedByEmail ?? null,
      isSuperAdmin: !!r.isSuperAdmin,
      permissions: Array.isArray(r.permissions) ? r.permissions : [],
    }));
  } catch {
    return [];
  }
}

async function addAdmin(data: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  avatarUrl?: string | null;
  permissions: Permission[];
}) {
  const res = await authedFetch('/api/admin/admins', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let detail = text;
    try {
      detail = JSON.parse(text)?.message || text;
    } catch { /* keep raw text */ }
    throw new Error(detail || `Add admin failed (${res.status})`);
  }
}

export default function AdminSettingsScreen() {
  return (
    <RequireAdminPermission permission="MANAGE_ADMIN_PERMISSIONS">
      <AdminSettingsContent />
    </RequireAdminPermission>
  );
}

function AdminSettingsContent() {
  const [admins, setAdmins] = useState<AdminRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);

  // Replaces native alert() for the add-admin flow's validation, success
  // and error messages.
  const popup = useAdminPopup();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  // Phone and avatar are NOT collected on the add-admin form — the new
  // admin sets them after signing in (My Profile page). Keeping them out
  // of the form keeps it focused on what only the inviting admin can
  // provide (login credentials + initial permissions).
  const [selectedPermissions, setSelectedPermissions] = useState<Permission[]>([]);

  const reload = async () => {
    setLoading(true);
    setAdmins(await getAdmins());
    setLoading(false);
  };

  useEffect(() => {
    reload();
  }, []);

  const togglePermission = (permission: Permission) => {
    setSelectedPermissions((prev) =>
      prev.includes(permission)
        ? prev.filter((item) => item !== permission)
        : [...prev, permission]
    );
  };

  const resetModal = () => {
    setEmail('');
    setPassword('');
    setFirstName('');
    setLastName('');
    setSelectedPermissions([]);
    setModalVisible(false);
  };

  const validationError = (message: string) =>
    popup.show({ variant: 'error', title: 'Check the form', message });

  const handleAddAdmin = async () => {
    // Validation mirrors what `lib/validation` enforces in the signup
    // form, so an admin can never be created with weaker credentials than
    // a regular user.
    if (!firstName.trim() || !checkNameValid(firstName.trim())) {
      validationError('First name must be 2–60 letters (spaces / hyphens allowed).');
      return;
    }
    if (!lastName.trim() || !checkNameValid(lastName.trim())) {
      validationError('Last name must be 2–60 letters (spaces / hyphens allowed).');
      return;
    }
    if (!email.trim()) {
      validationError('Email is required.');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      validationError('Please enter a valid email address.');
      return;
    }
    const pwErr = checkPasswordRule(password);
    if (pwErr) {
      validationError(pwErr);
      return;
    }

    try {
      setSubmitting(true);
      await addAdmin({
        email: email.trim(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        // phone and avatar are intentionally not part of this form — the
        // new admin can fill them in from /admin/me after they sign in.
        phone: null,
        avatarUrl: null,
        permissions: selectedPermissions,
      });
      resetModal();
      await reload();
      popup.show({
        variant: 'success',
        title: 'Admin added',
        message:
          'Tell them to sign in with the temporary password — they can '
          + 'change it and add phone / avatar from My Profile.',
      });
    } catch (err: any) {
      popup.show({
        variant: 'error',
        title: 'Could not add admin',
        message: err?.message || 'Please try again.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Local copies of the signup validators so this file doesn't depend on
  // lib/validation directly (those exports aren't used elsewhere in the
  // admin folder and have noisy import paths).
  function checkNameValid(s: string) {
    return /^[\p{L}][\p{L}\s\-']{1,59}$/u.test(s);
  }
  function checkPasswordRule(p: string): string | null {
    if (!p) return 'Password is required.';
    if (p.length < 8) return 'Password must be at least 8 characters.';
    if (!/[A-Z]/.test(p)) return 'Password must contain at least one uppercase letter.';
    if (!/[^a-zA-Z0-9]/.test(p)) return 'Password must contain at least one special character.';
    if (/\s/.test(p)) return 'Password must not contain spaces.';
    return null;
  }

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerRow}>
        <Text style={styles.title}>Admin Settings</Text>

        <Pressable style={styles.addButton} onPress={() => setModalVisible(true)}>
          <Ionicons name="add" size={20} color="#FFFFFF" />
          <Text style={styles.addButtonText}>Add New Admin</Text>
        </Pressable>
      </View>

      <View style={styles.list}>
        {loading ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator size="large" color="#FF0A6C" />
            <Text style={styles.emptyText}>Loading admins...</Text>
          </View>
        ) : admins.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="shield-checkmark-outline" size={36} color="#FF0A6C" />
            <Text style={styles.emptyText}>No admins found.</Text>
          </View>
        ) : (
          admins.map((admin) => (
            <View key={admin.id} style={styles.row}>
              {admin.avatarUrl ? (
                <Image source={{ uri: admin.avatarUrl }} style={styles.avatar} />
              ) : (
                <View style={styles.avatarFallback}>
                  <Ionicons name="person-outline" size={24} color="#FF0A6C" />
                </View>
              )}

              <View style={styles.info}>
                <Text style={styles.name}>
                  {admin.firstName} {admin.lastName}
                </Text>
                <Text style={styles.email}>{admin.email}</Text>
                <Text style={styles.meta}>Added {formatDate(admin.addedAt)}</Text>

                {/* Per spec:
                      • Super Admin → just say "Super Admin", no "added by"
                      • Anyone else → "Added by <email>" (never "by super admin") */}
                {admin.isSuperAdmin ? (
                  <Text style={[styles.meta, { color: '#FF0A6C', fontWeight: '900' }]}>
                    Super Admin
                  </Text>
                ) : (
                  <Text style={styles.meta}>
                    Added by {admin.addedByEmail || 'unknown'}
                  </Text>
                )}
              </View>

              <Pressable
                style={styles.permissionButton}
                onPress={() => router.push(`/admin/settings/${admin.id}` as any)}
              >
                <Text style={styles.permissionButtonText}>Manage Permissions</Text>
              </Pressable>
            </View>
          ))
        )}
      </View>

      <Modal transparent visible={modalVisible} animationType="fade">
        <View style={styles.modalOverlay}>
          <ScrollView
            style={styles.modalScroll}
            contentContainerStyle={styles.modalBox}
            showsVerticalScrollIndicator={false}
          >
            {/* Pink-accented header strip — same pattern as the polished
                request / report modals on the worker profile page. Icon
                tile + title + small caption. The X close button sits in
                the top-right corner and replaces the old "Cancel" footer
                button — modern modal pattern, works the same on web and
                mobile. */}
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderIcon}>
                <Ionicons name="person-add" size={20} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Add new admin</Text>
                <Text style={styles.modalHeaderCaption}>
                  They'll get an account with the permissions you pick
                  below.
                </Text>
              </View>
              <Pressable
                style={styles.modalCloseBtn}
                onPress={resetModal}
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={8}
              >
                <Ionicons name="close" size={20} color="#FF0A6C" />
              </Pressable>
            </View>

            <Text style={styles.modalSubtitle}>
              Fill the new admin's details. They can add a phone number and
              profile photo themselves from My Profile after signing in.
            </Text>

            <ModalField
              label="First name"
              required
              hint="2–60 letters. Spaces and hyphens are allowed."
              placeholder="e.g. Viola"
              value={firstName}
              onChangeText={(t) => setFirstName(capitalizeName(t))}
            />

            <ModalField
              label="Last name"
              required
              hint="2–60 letters. Spaces and hyphens are allowed."
              placeholder="e.g. Zeneli"
              value={lastName}
              onChangeText={(t) => setLastName(capitalizeName(t))}
            />

            <ModalField
              label="Email"
              required
              hint="They'll sign in with this address."
              placeholder="name@example.com"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />

            <ModalField
              label="Temporary password"
              required
              hint="At least 8 characters, with one uppercase letter and one special character. No spaces. They can change it after signing in."
              placeholder="Pick something secure"
              value={password}
              onChangeText={setPassword}
              autoCapitalize="none"
              // The eye toggle handles secureTextEntry internally so
              // the admin can verify the temp password they typed
              // before sending it to the new user.
              withVisibilityToggle
            />

            <Text style={styles.permissionsTitle}>Permissions</Text>

            <View style={styles.permissionsGrid}>
              {permissionOptions.map((permission) => (
                <PermissionCheckbox
                  key={permission.key}
                  label={permission.label}
                  checked={selectedPermissions.includes(permission.key)}
                  onPress={() => togglePermission(permission.key)}
                />
              ))}
            </View>

            {/* Footer now holds just the confirm button — the old Cancel
                button was replaced by the X in the modal header. */}
            <View style={styles.modalButtons}>
              <Pressable
                style={[styles.confirmButton, submitting && { opacity: 0.6 }]}
                onPress={handleAddAdmin}
                disabled={submitting}
              >
                <Text style={styles.confirmButtonText}>
                  {submitting ? 'Adding…' : 'Add Admin'}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {popup.element}
    </ScrollView>
  );
}

/**
 * Labeled input used in the Add Admin modal. Renders a bold label, a
 * smaller hint sentence underneath explaining the rule, then the input
 * itself — same pattern signup uses so the validation feels familiar.
 */
function ModalField({
  label,
  hint,
  required,
  withVisibilityToggle,
  ...inputProps
}: {
  label: string;
  hint?: string;
  required?: boolean;
  /**
   * When true the field hides its value behind dots like a password
   * (the caller can drop the explicit `secureTextEntry` prop) AND
   * shows an eye icon on the right edge that toggles between hidden
   * and revealed text. Used on the "Add new admin" Temporary password
   * field so the admin can verify what they typed before sending.
   */
  withVisibilityToggle?: boolean;
} & React.ComponentProps<typeof TextInput>) {
  const [revealed, setRevealed] = useState(false);
  return (
    <View style={styles.modalFieldBlock}>
      <Text style={styles.modalFieldLabel}>
        {label} {required ? <Text style={styles.modalFieldRequired}>*</Text> : null}
      </Text>
      {hint ? <Text style={styles.modalFieldHint}>{hint}</Text> : null}
      {withVisibilityToggle ? (
        // Layered layout: a normal TextInput with right-padding for the
        // icon, plus an absolutely-positioned Pressable holding the eye
        // icon. Tapping the icon toggles the local `revealed` flag
        // which inverts secureTextEntry — the same UX as every other
        // password field with a show/hide toggle on the web.
        <View style={styles.passwordFieldWrap}>
          <TextInput
            style={[styles.input, styles.passwordInputWithIcon]}
            placeholderTextColor="#9CA3AF"
            {...inputProps}
            secureTextEntry={!revealed}
          />
          <Pressable
            onPress={() => setRevealed((v) => !v)}
            style={styles.passwordEyeBtn}
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Hide password' : 'Show password'}
          >
            <Ionicons
              name={revealed ? 'eye-off-outline' : 'eye-outline'}
              size={18}
              color="#7A2645"
            />
          </Pressable>
        </View>
      ) : (
        <TextInput
          style={styles.input}
          placeholderTextColor="#9CA3AF"
          {...inputProps}
        />
      )}
    </View>
  );
}

function PermissionCheckbox({
  label,
  checked,
  onPress,
}: {
  label: string;
  checked: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.checkboxRow} onPress={onPress}>
      <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
        {checked && <Ionicons name="checkmark" size={15} color="#FFFFFF" />}
      </View>

      <Text style={styles.checkboxText}>{label}</Text>
    </Pressable>
  );
}

function formatDate(date: string) {
  if (!date) return '-';

  return new Date(date).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  content: {
    padding: isWeb ? 32 : 18,
    paddingBottom: isWeb ? 40 : 120,
  },
  headerRow: {
    flexDirection: isWeb ? 'row' : 'column',
    alignItems: isWeb ? 'center' : 'flex-start',
    justifyContent: 'space-between',
    gap: 14,
    marginBottom: 24,
  },
  title: {
    fontSize: isWeb ? 30 : 26,
    fontWeight: '900',
    color: '#100525',
  },
  addButton: {
    height: 46,
    borderRadius: 15,
    backgroundColor: '#FF0A6C',
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  addButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },
  list: {
    gap: 12,
  },
  row: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#ECECF2',
    flexDirection: isWeb ? 'row' : 'column',
    alignItems: isWeb ? 'center' : 'flex-start',
    gap: 14,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 18,
  },
  avatarFallback: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
    gap: 3,
  },
  name: {
    fontSize: 16,
    fontWeight: '900',
    color: '#100525',
  },
  email: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7A7A8C',
  },
  meta: {
    fontSize: 12,
    fontWeight: '700',
    color: '#9CA3AF',
  },
  permissionButton: {
    height: 42,
    borderRadius: 14,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFE1EC',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    alignSelf: isWeb ? 'center' : 'stretch',
  },
  permissionButtonText: {
    color: '#FF0A6C',
    fontSize: 13,
    fontWeight: '900',
  },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 30,
    borderWidth: 1,
    borderColor: '#ECECF2',
    alignItems: 'center',
  },
  emptyText: {
    marginTop: 10,
    fontSize: 15,
    fontWeight: '800',
    color: '#7A7A8C',
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(16, 5, 37, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  modalScroll: {
    width: isWeb ? 520 : '100%',
    maxHeight: '92%',
  },
  modalBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 26,
    padding: 24,
    // Pink contour + soft pink halo so the modal reads as an
    // intentional, branded surface instead of a plain white sheet.
    borderWidth: 1,
    borderColor: '#FFE9F2',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  // Pink-accented header strip at the top of the modal — matches the
  // polished modals on the worker profile page.
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 18,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#FFE4EE',
  },
  modalHeaderIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  // Top-right X close button — replaces the old footer "Cancel" button.
  // Sized so the tap target is comfortable on mobile while staying tidy
  // next to the title on web.
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  modalHeaderCaption: {
    color: '#6B7280',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 3,
    lineHeight: 16,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#100525',
    letterSpacing: 0.2,
  },
  modalSubtitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7A7A8C',
    marginBottom: 18,
    lineHeight: 18,
  },
  modalFieldBlock: { marginBottom: 10 },
  modalFieldLabel: {
    fontSize: 13,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 4,
  },
  modalFieldRequired: { color: '#FF0A6C', fontWeight: '900' },
  modalFieldHint: {
    fontSize: 11.5,
    color: '#6B7280',
    lineHeight: 16,
    marginBottom: 8,
  },
  input: {
    height: 48,
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 14,
    fontWeight: '700',
    color: '#100525',
    backgroundColor: '#FFF7FB',
    marginBottom: 12,
  },
  // Password field with show/hide eye — the wrapper provides the
  // position anchor for the absolutely-positioned button, and the
  // input itself gets extra right padding so the typed text never
  // sits under the icon.
  passwordFieldWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  passwordInputWithIcon: {
    paddingRight: 44,
  },
  passwordEyeBtn: {
    position: 'absolute',
    right: 6,
    top: 6,
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  permissionsTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#100525',
    marginTop: 8,
    marginBottom: 12,
  },
  permissionsGrid: {
    gap: 10,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: '#FF0A6C',
  },
  checkboxText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: '#100525',
  },
  modalButtons: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: 10,
    marginTop: 22,
  },
  cancelButton: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#F1F1F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonText: {
    color: '#7A7A8C',
    fontSize: 14,
    fontWeight: '900',
  },
  confirmButton: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },
});