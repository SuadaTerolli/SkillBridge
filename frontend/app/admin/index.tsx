import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { useAdminAuth } from '@/lib/adminAuth';

const isWeb = Platform.OS === 'web';

type DashboardData = {
  students: number;
  otherUsers: number;
  businesses: number;
  admins: number;
  pendingApprovals: number;
  pendingSkillSubmissions: number;
  openReports: number;
  totalRevenue: number;
};

const emptyData: DashboardData = {
  students: 0,
  otherUsers: 0,
  businesses: 0,
  admins: 0,
  pendingApprovals: 0,
  pendingSkillSubmissions: 0,
  openReports: 0,
  totalRevenue: 0,
};

/**
 * Fetch every dashboard tile in parallel. Each tile maps to a different
 * admin endpoint and a different permission — we can't bundle them into a
 * single call because an admin without MANAGE_REPORTS would otherwise lose
 * the unrelated tiles too. If any individual endpoint 403s (the admin lacks
 * that permission) we just leave that tile at 0.
 */
async function getDashboardData(): Promise<DashboardData> {
  const token = await getAccessToken();
  if (!token) return emptyData;
  const headers = { Authorization: `Bearer ${token}` };

  // Plain non-generic helper. Generic arrow functions (`<T,>(...)`) in .tsx
  // files trip Metro's Babel parser even though TypeScript accepts them, so
  // we use `any` here — the call site already destructures into typed vars.
  async function safeJson(url: string, fallback: any): Promise<any> {
    try {
      const res = await fetch(url, { headers });
      if (!res.ok) return fallback;
      return await res.json();
    } catch {
      return fallback;
    }
  }

  const [stats, admins, pendingStudents, pendingSkills, reports] =
    await Promise.all([
      safeJson(`${API_BASE_URL}/api/admin/statistics`, null),
      safeJson(`${API_BASE_URL}/api/admin/admins`, []),
      safeJson(`${API_BASE_URL}/api/admin/pending-students`, []),
      safeJson(`${API_BASE_URL}/api/admin/skills/pending`, []),
      safeJson(`${API_BASE_URL}/api/admin/reports`, []),
    ]);

  return {
    students: stats?.totalStudents ?? 0,
    otherUsers: stats?.totalOtherUsers ?? 0,
    businesses: stats?.totalBusinesses ?? 0,
    admins: Array.isArray(admins) ? admins.length : 0,
    pendingApprovals: Array.isArray(pendingStudents)
      ? pendingStudents.length
      : 0,
    pendingSkillSubmissions: Array.isArray(pendingSkills)
      ? pendingSkills.length
      : 0,
    openReports: Array.isArray(reports) ? reports.length : 0,
    totalRevenue: stats?.totalRevenue ?? 0,
  };
}

export default function AdminDashboardScreen() {
  const [data, setData] = useState<DashboardData>(emptyData);
  const [loading, setLoading] = useState(true);
  const { me, loading: meLoading } = useAdminAuth();

  useEffect(() => {
    if (meLoading) return; // wait until we know the admin is authenticated
    const loadDashboard = async () => {
      setLoading(true);
      const result = await getDashboardData();
      setData(result);
      setLoading(false);
    };

    loadDashboard();
  }, [meLoading]);

  const dashboardCards = [
    { title: 'Students', value: data.students, icon: 'school-outline' },
    { title: 'Other Users', value: data.otherUsers, icon: 'people-outline' },
    { title: 'Businesses', value: data.businesses, icon: 'business-outline' },
    { title: 'Admins', value: data.admins, icon: 'shield-checkmark-outline' },
    { title: 'Pending Approvals', value: data.pendingApprovals, icon: 'time-outline' },
    { title: 'Pending Skill Submissions', value: data.pendingSkillSubmissions, icon: 'ribbon-outline' },
    { title: 'Open Reports', value: data.openReports, icon: 'alert-circle-outline' },
    {
      title: 'Total Revenue',
      value: `€${data.totalRevenue}`,
      icon: 'cash-outline',
    },
  ];

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Personal greeting at the top — full first + last name when the
          admin profile is loaded, plain "Welcome!" while it's still
          fetching so the page doesn't briefly read "Welcome, !". */}
      <Text style={styles.title}>
        {me
          ? `Welcome, ${me.firstName ?? ''} ${me.lastName ?? ''}`.trim() + '!'
          : 'Welcome!'}
      </Text>
      <Text style={styles.subtitle}>Here's what's happening today.</Text>

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color="#FF0A6C" />
          <Text style={styles.loadingText}>Loading dashboard...</Text>
        </View>
      ) : (
        <View style={styles.cardsGrid}>
          {dashboardCards.map((card) => (
            <View key={card.title} style={styles.card}>
              <View style={styles.iconBox}>
                <Ionicons name={card.icon as any} size={24} color="#FF0A6C" />
              </View>

              <Text style={styles.cardValue}>{card.value}</Text>
              <Text style={styles.cardTitle}>{card.title}</Text>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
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
    marginBottom: 4,
  },
  subtitle: {
    fontSize: isWeb ? 15 : 13,
    fontWeight: '700',
    color: '#7A7A8C',
    marginBottom: 24,
  },
  cardsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: isWeb ? 18 : 12,
  },
  card: {
    width: isWeb ? '23%' : '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: isWeb ? 20 : 16,
    borderWidth: 1,
    borderColor: '#ECECF2',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 3,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  cardValue: {
    fontSize: isWeb ? 28 : 23,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 5,
  },
  cardTitle: {
    fontSize: isWeb ? 14 : 12,
    fontWeight: '700',
    color: '#7A7A8C',
  },
  loadingBox: {
    minHeight: 250,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    color: '#7A7A8C',
    fontWeight: '700',
  },
});