import React, { createContext, useContext, useEffect, useState } from 'react';
import { ActivityIndicator, View, StyleSheet } from 'react-native';
import { API_BASE_URL, getAccessToken } from './api';
import NoAccessPage from '../components/NoAccessPage';

/**
 * The permissions an admin can have. Mirrors the backend enum
 * com.skillbridge.model.AdminPermission. The frontend uses these strings to
 * gate UI — buttons and pages call `useAdminAuth().has('MANAGE_REPORTS')` and
 * `<RequireAdminPermission permission="MANAGE_REPORTS">` wraps a whole screen.
 */
export type AdminPermission =
  | 'APPROVE_STUDENTS'
  | 'MANAGE_REPORTS'
  | 'DELETE_ACCOUNTS'
  | 'VIEW_STATISTICS'
  | 'ADD_ADMINS'
  | 'REMOVE_ADMINS'
  | 'MANAGE_ADMIN_PERMISSIONS'
  | 'MANAGE_SKILLS';

export type AdminMe = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  /** Editable from /admin/me. Backend already exposes it on AdminResponse. */
  phone: string | null;
  avatarUrl: string | null;
  addedBy: string | null;
  isSuperAdmin: boolean;
  permissions: AdminPermission[];
  isActive: boolean;
  lastLoginAt: string | null;
  addedAt: string | null;
};

type AdminAuthContextValue = {
  loading: boolean;
  me: AdminMe | null;
  /** Convenience helper — true if super admin OR has the named permission. */
  has: (permission: AdminPermission) => boolean;
  /** Force-refetch /api/admin/admins/me (e.g. after the user updates their own permissions). */
  reload: () => Promise<void>;
};

const AdminAuthContext = createContext<AdminAuthContextValue>({
  loading: true,
  me: null,
  has: () => false,
  reload: async () => {},
});

/**
 * Provider for the admin layout. Fetches /api/admin/admins/me once on mount;
 * exposes the result + a has() helper to descendants via useAdminAuth().
 *
 * Super admins (addedBy = null) always pass has() — they implicitly have
 * every permission. Inactive admins fail every has() check.
 */
export function AdminAuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState<AdminMe | null>(null);

  const load = async () => {
    try {
      setLoading(true);
      const token = await getAccessToken();
      if (!token) {
        setMe(null);
        return;
      }
      const res = await fetch(`${API_BASE_URL}/api/admin/admins/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setMe(null);
        return;
      }
      const data: AdminMe = await res.json();
      setMe(data);
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const has = (permission: AdminPermission) => {
    if (!me || !me.isActive) return false;
    if (me.isSuperAdmin) return true;
    return me.permissions.includes(permission);
  };

  return (
    <AdminAuthContext.Provider value={{ loading, me, has, reload: load }}>
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth() {
  return useContext(AdminAuthContext);
}

/**
 * Wrapper that gates a whole page on a single permission. Renders a loading
 * spinner while the admin profile is being fetched, NoAccessPage if the admin
 * lacks the permission, and the children otherwise.
 *
 * Usage at the top of any admin page:
 *
 *   export default function StatisticsScreen() {
 *     return (
 *       <RequireAdminPermission permission="VIEW_STATISTICS">
 *         <StatisticsContent />
 *       </RequireAdminPermission>
 *     );
 *   }
 */
export function RequireAdminPermission({
  permission,
  children,
}: {
  permission: AdminPermission;
  children: React.ReactNode;
}) {
  const { loading, has } = useAdminAuth();
  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#FF0A6C" />
      </View>
    );
  }
  if (!has(permission)) {
    return <NoAccessPage />;
  }
  return <>{children}</>;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8F8FC',
  },
});
