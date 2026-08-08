import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { RequireAdminPermission } from '@/lib/adminAuth';

const isWeb = Platform.OS === 'web';

type UserGrowthItem = {
  month: string;
  students: number;
  otherUsers: number;
  businesses: number;
};

type RevenueItem = {
  month: string;
  totalAmount: number;
};

type StatisticsData = {
  totalStudents: number;
  totalOtherUsers: number;
  totalBusinesses: number;
  totalRevenue: number;
  revenueThisMonth: number;
  userGrowth: UserGrowthItem[];
  revenueHistory: RevenueItem[];
};

const emptyStatistics: StatisticsData = {
  totalStudents: 0,
  totalOtherUsers: 0,
  totalBusinesses: 0,
  totalRevenue: 0,
  revenueThisMonth: 0,
  userGrowth: [],
  revenueHistory: [],
};

async function getStatistics(): Promise<StatisticsData> {
  const token = await getAccessToken();
  if (!token) return emptyStatistics;
  const res = await fetch(`${API_BASE_URL}/api/admin/statistics`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return emptyStatistics;
  const data = await res.json();
  return {
    totalStudents: data?.totalStudents ?? 0,
    totalOtherUsers: data?.totalOtherUsers ?? 0,
    totalBusinesses: data?.totalBusinesses ?? 0,
    totalRevenue: data?.totalRevenue ?? 0,
    revenueThisMonth: data?.revenueThisMonth ?? 0,
    userGrowth: Array.isArray(data?.userGrowth) ? data.userGrowth : [],
    revenueHistory: Array.isArray(data?.revenueHistory)
      ? data.revenueHistory
      : [],
  };
}

export default function AdminStatisticsScreen() {
  return (
    <RequireAdminPermission permission="VIEW_STATISTICS">
      <StatisticsContent />
    </RequireAdminPermission>
  );
}

function StatisticsContent() {
  const [statistics, setStatistics] = useState<StatisticsData>(emptyStatistics);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadStatistics = async () => {
      setLoading(true);
      const result = await getStatistics();
      setStatistics(result);
      setLoading(false);
    };

    loadStatistics();
  }, []);

  const maxUsersValue = useMemo(() => {
    const values = statistics.userGrowth.flatMap((item) => [
      item.students,
      item.otherUsers,
      item.businesses,
    ]);

    return Math.max(...values, 1);
  }, [statistics.userGrowth]);

  const maxRevenueValue = useMemo(() => {
    const values = statistics.revenueHistory.map((item) => item.totalAmount);
    return Math.max(...values, 1);
  }, [statistics.revenueHistory]);

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title}>Statistics</Text>

      {loading ? (
        <View style={{ alignItems: 'center', padding: 30 }}>
          <ActivityIndicator size="large" color="#FF0A6C" />
        </View>
      ) : null}

      {/* Order requested by the user:
            1. Three user counters (students / other users / businesses)
            2. User-growth bar chart
            3. Two revenue counters (total / this month)
            4. Revenue history bar chart
          Two separate summary rows so the user counters never wrap with the
          revenue ones — keeps the visual grouping clean. */}
      <View style={styles.summaryGrid}>
        <SummaryCard label="Total Students" value={statistics.totalStudents} />
        <SummaryCard label="Total Other Users" value={statistics.totalOtherUsers} />
        <SummaryCard label="Total Businesses" value={statistics.totalBusinesses} />
      </View>

      <View style={styles.chartCard}>
        <Text style={styles.chartTitle}>Users Over Time</Text>

        {statistics.userGrowth.length === 0 ? (
          <EmptyChartText />
        ) : (
          <>
            <View style={styles.legendRow}>
              <Legend color="#FF0A6C" text="Students" />
              <Legend color="#6C63FF" text="Other Users" />
              <Legend color="#10B981" text="Businesses" />
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.chartWrapper}>
                {statistics.userGrowth.map((item) => (
                  <View key={item.month} style={styles.group}>
                    <View style={styles.bars}>
                      <Bar value={item.students} max={maxUsersValue} color="#FF0A6C" />
                      <Bar value={item.otherUsers} max={maxUsersValue} color="#6C63FF" />
                      <Bar value={item.businesses} max={maxUsersValue} color="#10B981" />
                    </View>

                    <Text style={styles.monthLabel}>{item.month}</Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          </>
        )}
      </View>

      <View style={styles.summaryGrid}>
        <SummaryCard
          label="Total Revenue"
          value={`${statistics.totalRevenue} EUR`}
        />
        <SummaryCard
          label="Revenue this month"
          value={`${statistics.revenueThisMonth} EUR`}
        />
      </View>

      <View style={styles.chartCard}>
        <Text style={styles.chartTitle}>Revenue Over Time</Text>

        {statistics.revenueHistory.length === 0 ? (
          <EmptyChartText />
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chartWrapper}>
              {statistics.revenueHistory.map((item) => (
                <View key={item.month} style={styles.group}>
                  <View style={styles.bars}>
                    <Bar
                      value={item.totalAmount}
                      max={maxRevenueValue}
                      color="#FF0A6C"
                      wide
                    />
                  </View>

                  <Text style={styles.monthLabel}>{item.month}</Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </View>
    </ScrollView>
  );
}

function SummaryCard({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <View style={styles.summaryCard}>
      <View style={styles.iconBox}>
        <Ionicons name="stats-chart-outline" size={22} color="#FF0A6C" />
      </View>

      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

function Bar({
  value,
  max,
  color,
  wide,
}: {
  value: number;
  max: number;
  color: string;
  wide?: boolean;
}) {
  const height = Math.max((value / max) * 160, value > 0 ? 8 : 0);

  return (
    <View style={styles.barColumn}>
      <Text style={styles.barValue}>{value}</Text>
      <View
        style={[
          styles.bar,
          {
            height,
            backgroundColor: color,
            width: wide ? 28 : 14,
          },
        ]}
      />
    </View>
  );
}

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{text}</Text>
    </View>
  );
}

function EmptyChartText() {
  return (
    <View style={styles.emptyChart}>
      <Text style={styles.emptyText}>
        Statistics will appear here after the backend database is connected.
      </Text>
    </View>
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
    marginBottom: 24,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: isWeb ? 18 : 12,
    marginBottom: 22,
  },
  summaryCard: {
    width: isWeb ? '23%' : '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: isWeb ? 20 : 16,
    borderWidth: 1,
    borderColor: '#ECECF2',
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  iconBox: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  summaryValue: {
    fontSize: isWeb ? 24 : 20,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 4,
  },
  summaryLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7A7A8C',
  },
  chartCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: isWeb ? 24 : 18,
    borderWidth: 1,
    borderColor: '#ECECF2',
    marginBottom: 20,
  },
  chartTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 16,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    marginBottom: 18,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 999,
  },
  legendText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#7A7A8C',
  },
  chartWrapper: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 18,
    minHeight: 230,
    paddingTop: 10,
    paddingRight: 10,
  },
  group: {
    alignItems: 'center',
    gap: 8,
  },
  bars: {
    height: 190,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 5,
  },
  barColumn: {
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  bar: {
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  barValue: {
    fontSize: 10,
    fontWeight: '800',
    color: '#7A7A8C',
    marginBottom: 4,
  },
  monthLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#7A7A8C',
    maxWidth: 70,
    textAlign: 'center',
  },
  emptyChart: {
    height: 180,
    borderRadius: 18,
    backgroundColor: '#FFF7FB',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  emptyText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#7A7A8C',
    textAlign: 'center',
  },
});