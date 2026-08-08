// app/admin/users/index.tsx

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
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
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';

type UserRole = 'STUDENT' | 'OTHER_USER' | 'BUSINESS' | 'ADMIN';
type SortOption = 'Newest' | 'Oldest';
type FilterTab = 'All' | 'Students' | 'Other Users' | 'Businesses' | 'Admins';

type UserRow = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  joinedDate: string;
  isActive: boolean;
  avatarUrl?: string | null;
  /** Admins only — true if seed super admin or holds every permission.
   *  Used by the list to draw a "Super Admin" chip so admins know who
   *  is untouchable before they click into the detail page. */
  isSuperAdmin?: boolean;
};

const filterTabs: FilterTab[] = [
  'All',
  'Students',
  'Other Users',
  'Businesses',
  'Admins',
];

const roleLabels: Record<UserRole, string> = {
  STUDENT: 'Student',
  OTHER_USER: 'Other User',
  BUSINESS: 'Business',
  ADMIN: 'Admin',
};

/**
 * Fetch everything that lives under /api/admin/users + /api/admin/admins
 * and flatten it into UserRow shape. The user-management endpoints return
 * the role-specific DTOs (StudentResponse / OtherUserResponse / etc.) — we
 * normalize them here so the filter tabs and sort don't have to special-case
 * each role.
 */
async function getUsers(): Promise<UserRow[]> {
  const token = await getAccessToken();
  if (!token) return [];
  const headers = { Authorization: `Bearer ${token}` };

  const safeFetch = async (url: string): Promise<any[]> => {
    try {
      const res = await fetch(url, { headers });
      if (!res.ok) return [];
      const json = await res.json();
      return Array.isArray(json) ? json : [];
    } catch {
      return [];
    }
  };

  const [students, otherUsers, businesses, admins] = await Promise.all([
    safeFetch(`${API_BASE_URL}/api/admin/users?type=student`),
    safeFetch(`${API_BASE_URL}/api/admin/users?type=other_user`),
    safeFetch(`${API_BASE_URL}/api/admin/users?type=business`),
    safeFetch(`${API_BASE_URL}/api/admin/admins`),
  ]);

  const rows: UserRow[] = [];
  for (const s of students) {
    rows.push({
      id: s.id,
      name: `${s.firstName ?? ''} ${s.lastName ?? ''}`.trim() || s.email,
      email: s.email ?? '',
      role: 'STUDENT',
      joinedDate: s.createdAt ?? '',
      isActive: !!s.isActive,
      avatarUrl: s.avatarUrl ?? null,
    });
  }
  for (const u of otherUsers) {
    rows.push({
      id: u.id,
      name: `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email,
      email: u.email ?? '',
      role: 'OTHER_USER',
      joinedDate: u.createdAt ?? '',
      isActive: !!u.isActive,
      avatarUrl: u.avatarUrl ?? null,
    });
  }
  for (const b of businesses) {
    rows.push({
      id: b.id,
      name: b.businessName ?? b.email,
      email: b.email ?? '',
      role: 'BUSINESS',
      joinedDate: b.createdAt ?? '',
      isActive: !!b.isActive,
      avatarUrl: b.logoUrl ?? null,
    });
  }
  for (const a of admins) {
    rows.push({
      id: a.id,
      name: `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim() || a.email,
      email: a.email ?? '',
      role: 'ADMIN',
      joinedDate: a.addedAt ?? '',
      isActive: !!a.isActive,
      avatarUrl: a.avatarUrl ?? null,
      isSuperAdmin: !!a.isSuperAdmin,
    });
  }
  return rows;
}

export default function AdminUsersScreen() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<FilterTab>('All');
  const [sortBy, setSortBy] = useState<SortOption>('Newest');

  useEffect(() => {
    const loadUsers = async () => {
      setLoading(true);
      const result = await getUsers();
      setUsers(result);
      setLoading(false);
    };

    loadUsers();
  }, []);

  const filteredUsers = useMemo(() => {
    let result = [...users];

    if (activeTab !== 'All') {
      result = result.filter((user) => {
        if (activeTab === 'Students') return user.role === 'STUDENT';
        if (activeTab === 'Other Users') return user.role === 'OTHER_USER';
        if (activeTab === 'Businesses') return user.role === 'BUSINESS';
        if (activeTab === 'Admins') return user.role === 'ADMIN';
        return true;
      });
    }

    result.sort((a, b) => {
      const dateA = new Date(a.joinedDate).getTime();
      const dateB = new Date(b.joinedDate).getTime();

      return sortBy === 'Newest' ? dateB - dateA : dateA - dateB;
    });

    return result;
  }, [users, activeTab, sortBy]);

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerRow}>
        <Text style={styles.title}>Users</Text>

        <View style={styles.sortOptions}>
          <Text style={styles.sortLabel}>Sort by:</Text>

          <Pressable
            style={[
              styles.sortChip,
              sortBy === 'Newest' && styles.sortChipActive,
            ]}
            onPress={() => setSortBy('Newest')}
          >
            <Text
              style={[
                styles.sortChipText,
                sortBy === 'Newest' && styles.sortChipTextActive,
              ]}
            >
              Newest
            </Text>
          </Pressable>

          <Pressable
            style={[
              styles.sortChip,
              sortBy === 'Oldest' && styles.sortChipActive,
            ]}
            onPress={() => setSortBy('Oldest')}
          >
            <Text
              style={[
                styles.sortChipText,
                sortBy === 'Oldest' && styles.sortChipTextActive,
              ]}
            >
              Oldest
            </Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabs}
      >
        {filterTabs.map((tab) => (
          <Pressable
            key={tab}
            style={[styles.tab, activeTab === tab && styles.tabActive]}
            onPress={() => setActiveTab(tab)}
          >
            <Text
              style={[
                styles.tabText,
                activeTab === tab && styles.tabTextActive,
              ]}
            >
              {tab}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      <View style={styles.list}>
        {loading ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator size="large" color="#FF0A6C" />
            <Text style={styles.emptyText}>Loading users...</Text>
          </View>
        ) : filteredUsers.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="people-outline" size={34} color="#FF0A6C" />

            <Text style={styles.emptyTitle}>No users found</Text>

            <Text style={styles.emptyText}>
              Try a different filter, or check that the backend is reachable.
            </Text>
          </View>
        ) : (
          filteredUsers.map((user) => (
            <UserListRow key={user.id} user={user} />
          ))
        )}
      </View>
    </ScrollView>
  );
}

function UserListRow({ user }: { user: UserRow }) {
  const rolePath =
    user.role === 'STUDENT'
      ? 'student'
      : user.role === 'OTHER_USER'
        ? 'other_user'
        : user.role === 'BUSINESS'
          ? 'business'
          : 'admin';

  return (
    <Pressable
      style={styles.userRow}
      onPress={() =>
        router.push(`/admin/users/${rolePath}/${user.id}` as any)
      }
    >
      {/* Two-zone layout: profile (avatar + name + email) on the left,
          meta strip (role + status + date) on the right. On web both zones
          sit on a single horizontal row; on mobile the meta strip wraps
          underneath the profile zone — much more compact than the old
          "stack each field as its own row" layout. */}
      <View style={styles.profileZone}>
        {user.avatarUrl ? (
          <Image source={{ uri: user.avatarUrl }} style={styles.avatar} />
        ) : (
          <View style={styles.avatarFallback}>
            <Ionicons
              name={
                user.role === 'BUSINESS'
                  ? 'business-outline'
                  : 'person-outline'
              }
              size={20}
              color="#FF0A6C"
            />
          </View>
        )}

        <View style={styles.userInfo}>
          <View style={styles.userNameRow}>
            <Text style={styles.userName} numberOfLines={1}>
              {user.name}
            </Text>
            {user.isSuperAdmin ? (
              <View style={styles.superAdminBadge}>
                <Ionicons name="shield-checkmark" size={10} color="#FFFFFF" />
                <Text style={styles.superAdminBadgeText}>Super Admin</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.userEmail} numberOfLines={1}>
            {user.email}
          </Text>
        </View>
      </View>

      <View style={styles.metaZone}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{roleLabels[user.role]}</Text>
        </View>

        <View
          style={[
            styles.statusBadge,
            user.isActive ? styles.activeBadge : styles.inactiveBadge,
          ]}
        >
          <Text
            style={[
              styles.statusText,
              user.isActive ? styles.activeText : styles.inactiveText,
            ]}
          >
            {user.isActive ? 'Active' : 'Inactive'}
          </Text>
        </View>

        <Text style={styles.joinedDate}>
          {formatDate(user.joinedDate)}
        </Text>
      </View>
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
    justifyContent: 'space-between',
    alignItems: isWeb ? 'center' : 'flex-start',
    gap: 14,
    marginBottom: 20,
  },

  title: {
    fontSize: isWeb ? 30 : 26,
    fontWeight: '900',
    color: '#100525',
  },

  sortOptions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },

  sortLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: '#7A7A8C',
  },

  sortChip: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#ECECF2',
    alignItems: 'center',
    justifyContent: 'center',
  },

  sortChipActive: {
    backgroundColor: '#FF0A6C',
    borderColor: '#FF0A6C',
  },

  sortChipText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#7A7A8C',
  },

  sortChipTextActive: {
    color: '#FFFFFF',
  },

  tabs: {
    gap: 10,
    marginBottom: 22,
  },

  tab: {
    paddingHorizontal: 18,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#ECECF2',
    alignItems: 'center',
    justifyContent: 'center',
  },

  tabActive: {
    backgroundColor: '#FF0A6C',
    borderColor: '#FF0A6C',
  },

  tabText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#7A7A8C',
  },

  tabTextActive: {
    color: '#FFFFFF',
  },

  list: {
    gap: 12,
  },

  // Card row. On web: single horizontal row. On mobile: two zones —
  // the profile zone (avatar + name + email) on top, the meta strip
  // (role + status + date) wrapping underneath.
  userRow: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingVertical: isWeb ? 14 : 12,
    paddingHorizontal: isWeb ? 16 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
    flexDirection: isWeb ? 'row' : 'column',
    alignItems: isWeb ? 'center' : 'stretch',
    gap: isWeb ? 14 : 10,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },

  // Profile zone: avatar (left) + name/email column (right). Always a
  // horizontal mini-row even when the parent is in column mode on mobile.
  profileZone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: isWeb ? 1 : undefined,
    minWidth: 0,
  },

  avatar: {
    width: 46,
    height: 46,
    borderRadius: 16,
  },

  avatarFallback: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },

  userInfo: {
    flex: 1,
    minWidth: 0,
  },

  userNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
    marginBottom: 2,
  },

  userName: {
    fontSize: 14,
    fontWeight: '900',
    color: '#100525',
    flexShrink: 1,
  },

  superAdminBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FF0A6C',
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 999,
  },
  superAdminBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '900',
  },

  userEmail: {
    fontSize: 12,
    fontWeight: '600',
    color: '#7A7A8C',
  },

  // Meta zone: role chip + status chip + date pill. Wraps neatly under
  // the profile zone on mobile.
  metaZone: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },

  badge: {
    backgroundColor: '#FFF0F6',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },

  badgeText: {
    color: '#FF0A6C',
    fontSize: 11,
    fontWeight: '900',
  },

  joinedDate: {
    fontSize: 11,
    fontWeight: '700',
    color: '#9CA3AF',
    minWidth: isWeb ? 96 : undefined,
  },

  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },

  activeBadge: {
    backgroundColor: '#EAFBF1',
  },

  inactiveBadge: {
    backgroundColor: '#FFF1F2',
  },

  statusText: {
    fontSize: 11,
    fontWeight: '900',
  },

  activeText: {
    color: '#16A34A',
  },

  inactiveText: {
    color: '#E11D48',
  },

  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 28,
    borderWidth: 1,
    borderColor: '#ECECF2',
    alignItems: 'center',
  },

  emptyTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#100525',
    marginTop: 10,
    marginBottom: 6,
  },

  emptyText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7A7A8C',
    textAlign: 'center',
  },
});