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
import { RequireAdminPermission } from '@/lib/adminAuth';

const isWeb = Platform.OS === 'web';

type UserRole = 'student' | 'other_user' | 'business';
type FilterTab = 'All' | 'Students' | 'Other Users' | 'Businesses';

type ReportedUserRow = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatarUrl?: string | null;
  reportCount: number;
};

const filterTabs: FilterTab[] = ['All', 'Students', 'Other Users', 'Businesses'];

/**
 * /api/admin/reports returns the most-reported users grouped by reportedUser.
 * The exact shape varies by backend version; we coalesce common field names
 * (reportedUserId, reportedUserType, reportedUserName, reportedUserEmail,
 * reportedUserAvatarUrl, reportCount) and drop rows without an id.
 */
async function getReportedUsers(): Promise<ReportedUserRow[]> {
  const token = await getAccessToken();
  if (!token) return [];
  const res = await fetch(`${API_BASE_URL}/api/admin/reports`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return [];
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : [])
    .map((r: any): ReportedUserRow | null => {
      const role = (r.reportedUserType ?? r.userType ?? '').toLowerCase();
      const id = r.reportedUserId ?? r.userId ?? r.id;
      if (!id) return null;
      return {
        id,
        name: r.reportedUserName ?? r.userName ?? '',
        email: r.reportedUserEmail ?? r.userEmail ?? '',
        role: (role || 'student') as UserRole,
        avatarUrl: r.reportedUserAvatarUrl ?? r.userAvatarUrl ?? null,
        reportCount: r.reportCount ?? r.count ?? 1,
      };
    })
    .filter((x): x is ReportedUserRow => x !== null);
}

export default function ReportsScreen() {
  return (
    <RequireAdminPermission permission="MANAGE_REPORTS">
      <ReportsContent />
    </RequireAdminPermission>
  );
}

function ReportsContent() {
  const [reportedUsers, setReportedUsers] = useState<ReportedUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<FilterTab>('All');

  useEffect(() => {
    const loadReports = async () => {
      setLoading(true);
      const result = await getReportedUsers();
      setReportedUsers(result);
      setLoading(false);
    };

    loadReports();
  }, []);

  const filteredUsers = useMemo(() => {
    let result = [...reportedUsers];

    if (activeTab !== 'All') {
      result = result.filter((user) => {
        if (activeTab === 'Students') return user.role === 'student';
        if (activeTab === 'Other Users') return user.role === 'other_user';
        if (activeTab === 'Businesses') return user.role === 'business';
        return true;
      });
    }

    return result.sort((a, b) => b.reportCount - a.reportCount);
  }, [reportedUsers, activeTab]);

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title}>Reports</Text>
      <Text style={styles.subtitle}>Users listed from most reported to least.</Text>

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
            <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>
              {tab}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      <View style={styles.list}>
        {loading ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator size="large" color="#FF0A6C" />
            <Text style={styles.emptyText}>Loading reports...</Text>
          </View>
        ) : filteredUsers.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="alert-circle-outline" size={36} color="#FF0A6C" />
            <Text style={styles.emptyText}>No reports found.</Text>
          </View>
        ) : (
          filteredUsers.map((user) => <ReportedUserRowCard key={user.id} user={user} />)
        )}
      </View>
    </ScrollView>
  );
}

function ReportedUserRowCard({ user }: { user: ReportedUserRow }) {
  // Same compact pattern as the users list: profile zone (avatar + name +
  // email packed horizontally) on top, meta strip (role chip + report
  // count pill) wrapping underneath on mobile.
  return (
    <Pressable
      style={styles.row}
      onPress={() => router.push(`/admin/reports/user/${user.role}/${user.id}` as any)}
    >
      <View style={styles.profileZone}>
        {user.avatarUrl ? (
          <Image source={{ uri: user.avatarUrl }} style={styles.avatar} />
        ) : (
          <View style={styles.avatarFallback}>
            <Ionicons
              name={user.role === 'business' ? 'business-outline' : 'person-outline'}
              size={20}
              color="#FF0A6C"
            />
          </View>
        )}

        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={1}>{user.name}</Text>
          <Text style={styles.email} numberOfLines={1}>{user.email}</Text>
        </View>
      </View>

      <View style={styles.metaZone}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{formatRole(user.role)}</Text>
        </View>

        <View style={styles.reportPill}>
          <Ionicons name="alert-circle" size={11} color="#E11D48" />
          <Text style={styles.reportPillText}>
            {user.reportCount} {user.reportCount === 1 ? 'report' : 'reports'}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

function formatRole(role: UserRole) {
  if (role === 'student') return 'Student';
  if (role === 'other_user') return 'Other User';
  return 'Business';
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
  title: {
    fontSize: isWeb ? 30 : 26,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#7A7A8C',
    marginBottom: 22,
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
  row: {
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
  // Avatar + identity packed into a horizontal mini-row so mobile uses
  // both axes instead of stacking the avatar above the text.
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
  info: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: 14,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 2,
  },
  email: {
    fontSize: 12,
    fontWeight: '600',
    color: '#7A7A8C',
  },
  // Right-hand zone on web, wrapping strip underneath on mobile.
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
  // Pinkish-red pill highlighting the report count — same prominence as
  // the role chip but visually flags this as the "danger" metric.
  reportPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFE4E6',
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  reportPillText: {
    color: '#E11D48',
    fontSize: 11,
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
  },
});