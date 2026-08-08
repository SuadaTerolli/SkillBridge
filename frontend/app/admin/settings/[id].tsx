import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { useAdminPopup } from '@/components/AdminPopup';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { RequireAdminPermission, useAdminAuth } from '@/lib/adminAuth';

const isWeb = Platform.OS === 'web';

// Uppercase to match the backend enum AdminPermission.
type Permission =
  | 'APPROVE_STUDENTS'
  | 'MANAGE_REPORTS'
  | 'DELETE_ACCOUNTS'
  | 'VIEW_STATISTICS'
  | 'ADD_ADMINS'
  | 'REMOVE_ADMINS'
  | 'MANAGE_ADMIN_PERMISSIONS'
  | 'MANAGE_SKILLS';

type AdminDetail = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  avatarUrl?: string | null;
  addedByName?: string | null;
  addedAt: string;
  lastLoginAt?: string | null;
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

async function getAdminDetail(id: string): Promise<AdminDetail | null> {
  try {
    const res = await authedFetch(`/api/admin/admins/${id}`);
    if (!res.ok) return null;
    const r = await res.json();
    return {
      id: r.id,
      firstName: r.firstName ?? '',
      lastName: r.lastName ?? '',
      email: r.email ?? '',
      phone: r.phone ?? null,
      avatarUrl: r.avatarUrl ?? null,
      addedByName: r.addedByName ?? null,
      addedAt: r.addedAt ?? '',
      lastLoginAt: r.lastLoginAt ?? null,
      isSuperAdmin: !!r.isSuperAdmin,
      permissions: Array.isArray(r.permissions) ? r.permissions : [],
    };
  } catch {
    return null;
  }
}

async function saveAdminPermissions(id: string, permissions: Permission[]) {
  const res = await authedFetch(`/api/admin/admins/${id}/permissions`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ permissions }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Save failed (${res.status})`);
  }
}

async function removeAdmin(id: string) {
  const res = await authedFetch(`/api/admin/admins/${id}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Remove failed (${res.status})`);
  }
}

export default function AdminPermissionDetailScreen() {
  return (
    <RequireAdminPermission permission="MANAGE_ADMIN_PERMISSIONS">
      <AdminPermissionDetailContent />
    </RequireAdminPermission>
  );
}

function AdminPermissionDetailContent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, has } = useAdminAuth();

  const [admin, setAdmin] = useState<AdminDetail | null>(null);
  const [selectedPermissions, setSelectedPermissions] = useState<Permission[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  // Designed popups for save success / errors / confirm-remove.
  const popup = useAdminPopup();

  // Editing your own permissions is rejected by the backend; hide the
  // controls in that case so the admin doesn't get a confusing 403.
  const isSelf = !!me && me.id === id;
  const canRemove = has('REMOVE_ADMINS') && !isSelf && !admin?.isSuperAdmin;

  useEffect(() => {
    if (!id) return;

    const loadAdmin = async () => {
      setLoading(true);
      const result = await getAdminDetail(id);
      setAdmin(result);
      if (result) setSelectedPermissions(result.permissions);
      setLoading(false);
    };

    loadAdmin();
  }, [id]);

  const togglePermission = (permission: Permission) => {
    setSelectedPermissions((prev) =>
      prev.includes(permission)
        ? prev.filter((item) => item !== permission)
        : [...prev, permission]
    );
  };

  const handleSave = async () => {
    if (!id) return;
    try {
      setSaving(true);
      await saveAdminPermissions(id, selectedPermissions);
      popup.show({
        variant: 'success',
        title: 'Permissions saved',
        message: 'The admin will see the updated permissions on their next page load.',
        onClose: () => router.back(),
      });
    } catch (err: any) {
      popup.show({
        variant: 'error',
        title: 'Save failed',
        message: err?.message || 'Could not save permissions.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!id) return;
    const ok = await new Promise<boolean>((resolve) =>
      popup.show({
        variant: 'confirm',
        title: 'Remove this admin?',
        message: 'They will lose access immediately. This cannot be undone.',
        confirmText: 'Remove',
        cancelText: 'Cancel',
        onClose: resolve,
      }),
    );
    if (!ok) return;
    try {
      setRemoving(true);
      await removeAdmin(id);
      popup.show({
        variant: 'success',
        title: 'Admin removed',
        message: 'They no longer have access to the admin panel.',
        onClose: () => router.back(),
      });
    } catch (err: any) {
      popup.show({
        variant: 'error',
        title: 'Remove failed',
        message: err?.message || 'Could not remove the admin.',
      });
    } finally {
      setRemoving(false);
    }
  };

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerRow}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color="#FF0A6C" />
        </Pressable>

        <Text style={styles.title}>Admin Profile</Text>
      </View>

      {loading ? (
        <View style={styles.emptyBox}>
          <ActivityIndicator size="large" color="#FF0A6C" />
          <Text style={styles.emptyText}>Loading admin profile…</Text>
        </View>
      ) : !admin ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            Could not find this admin. They may have been removed.
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.profileCard}>
            {admin.avatarUrl ? (
              <Image source={{ uri: admin.avatarUrl }} style={styles.avatarLarge} />
            ) : (
              <View style={styles.avatarLargeFallback}>
                <Ionicons name="person-outline" size={40} color="#FF0A6C" />
              </View>
            )}

            <Text style={styles.name}>
              {admin.firstName} {admin.lastName}
            </Text>

            {admin.isSuperAdmin ? (
              <View style={styles.superAdminChip}>
                <Ionicons name="shield-checkmark" size={12} color="#FFFFFF" />
                <Text style={styles.superAdminChipText}>Super Admin · permissions locked</Text>
              </View>
            ) : null}

            <Text style={styles.email}>{admin.email}</Text>

            {admin.phone ? <Text style={styles.meta}>Phone: {admin.phone}</Text> : null}

            <Text style={styles.meta}>
              Added by: {admin.addedByName || 'Super Admin'}
            </Text>

            <Text style={styles.meta}>Added on: {formatDate(admin.addedAt)}</Text>

            <Text style={styles.meta}>
              Last login: {formatDateTime(admin.lastLoginAt)}
            </Text>
          </View>

          <View style={styles.permissionsCard}>
            <Text style={styles.permissionsTitle}>Permissions</Text>
            {isSelf ? (
              <Text style={styles.permissionsHint}>
                Read-only — you can see what you have but you can't change
                your own permissions.
              </Text>
            ) : admin.isSuperAdmin ? (
              <Text style={styles.permissionsHint}>
                Super admin permissions can't be edited.
              </Text>
            ) : (
              <Text style={styles.permissionsHint}>
                Tap each permission to toggle it, then press Save to commit.
              </Text>
            )}

            <View style={styles.permissionsGrid}>
              {permissionOptions.map((permission) => {
                // Self + super-admin views render the checkboxes as
                // non-interactive — the user can SEE which permissions
                // are granted (ticks stay rendered) but tapping does
                // nothing. The Save button is also hidden in those cases.
                const readOnly = isSelf || !!admin.isSuperAdmin;
                return (
                  <PermissionCheckbox
                    key={permission.key}
                    label={permission.label}
                    checked={selectedPermissions.includes(permission.key)}
                    onPress={() => {
                      if (readOnly) return;
                      togglePermission(permission.key);
                    }}
                    disabled={readOnly}
                  />
                );
              })}
            </View>
          </View>

          {isSelf ? (
            <View style={styles.noteBox}>
              <View style={styles.noteIcon}>
                <Ionicons name="information-circle" size={18} color="#A35E00" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.noteTitle}>Heads up</Text>
                <Text style={styles.noteText}>
                  You can't change your own permissions or remove yourself.
                  Ask another admin (or the super admin) to make changes to
                  your account.
                </Text>
              </View>
            </View>
          ) : admin.isSuperAdmin ? (
            <View style={styles.noteBox}>
              <View style={styles.noteIcon}>
                <Ionicons name="shield-checkmark" size={18} color="#A35E00" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.noteTitle}>Super admin</Text>
                <Text style={styles.noteText}>
                  Super admin permissions can't be edited from any account.
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.buttons}>
              <Pressable
                style={[styles.saveButton, saving && { opacity: 0.6 }]}
                onPress={handleSave}
                disabled={saving}
              >
                <Text style={styles.buttonText}>
                  {saving ? 'Saving…' : 'Save Permissions'}
                </Text>
              </Pressable>

              {canRemove ? (
                <Pressable
                  style={[styles.removeButton, removing && { opacity: 0.6 }]}
                  onPress={handleRemove}
                  disabled={removing}
                >
                  <Text style={styles.buttonText}>
                    {removing ? 'Removing…' : 'Remove Admin'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )}
        </>
      )}

      {popup.element}
    </ScrollView>
  );
}

function PermissionCheckbox({
  label,
  checked,
  onPress,
  disabled,
}: {
  label: string;
  checked: boolean;
  onPress: () => void;
  /** When true, the row is dimmed and tapping does nothing — used for
   *  the current admin viewing their own permissions, and for super-admin
   *  rows where permissions are not editable. */
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={[styles.checkboxRow, disabled && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={disabled}
    >
      <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
        {checked && <Ionicons name="checkmark" size={15} color="#FFFFFF" />}
      </View>

      <Text style={styles.checkboxText}>{label}</Text>
    </Pressable>
  );
}

function formatDate(date?: string | null) {
  if (!date) return '-';

  return new Date(date).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatDateTime(date?: string | null) {
  if (!date) return '-';

  return new Date(date).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 24,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: isWeb ? 30 : 26,
    fontWeight: '900',
    color: '#100525',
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
    fontSize: 15,
    fontWeight: '800',
    color: '#7A7A8C',
    textAlign: 'center',
  },

  // Amber/gold "note" callout — replaces the old white emptyBox so the
  // trailing explainer no longer looks like a third equal-weight card
  // sitting under the permissions block. Extra marginTop pulls it
  // away from the permissions card, soft amber background reads as
  // "informational footnote" rather than "primary content".
  noteBox: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: '#FFF6E0',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderLeftWidth: 4,
    borderLeftColor: '#E9C77F',
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderTopColor: '#F2DDA8',
    borderRightColor: '#F2DDA8',
    borderBottomColor: '#F2DDA8',
  },
  noteIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#FFF0CF',
    borderWidth: 1,
    borderColor: '#E9C77F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteTitle: {
    color: '#7A4500',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  noteText: {
    color: '#5B3700',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },
  profileCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 24,
    borderWidth: 1,
    borderColor: '#ECECF2',
    alignItems: 'center',
    marginBottom: 18,
  },
  avatarLarge: {
    width: 105,
    height: 105,
    borderRadius: 34,
    marginBottom: 16,
  },
  avatarLargeFallback: {
    width: 105,
    height: 105,
    borderRadius: 34,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  name: {
    fontSize: 22,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 4,
  },
  email: {
    fontSize: 14,
    fontWeight: '800',
    color: '#7A7A8C',
    marginBottom: 12,
  },
  superAdminChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FF0A6C',
    marginBottom: 10,
  },
  superAdminChipText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '900',
  },
  meta: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7A7A8C',
    marginTop: 4,
  },
  permissionsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  permissionsTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 8,
  },
  permissionsHint: {
    fontSize: 12.5,
    color: '#6B7280',
    lineHeight: 18,
    marginBottom: 14,
  },
  permissionsGrid: {
    gap: 12,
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
  // Two buttons in a single row on both web and mobile — the user
  // explicitly asked for Save Permissions + Remove Admin to sit
  // side by side on a phone too. flexBasis 0 + flex 1 distributes
  // them evenly and lets the labels wrap onto two lines if needed
  // without one button blowing wider than the other.
  buttons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  saveButton: {
    flex: 1,
    flexBasis: 0,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 14,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeButton: {
    flex: 1,
    flexBasis: 0,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 14,
    backgroundColor: '#E11D48',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
    textAlign: 'center',
  },
});