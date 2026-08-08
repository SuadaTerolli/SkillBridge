import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
const isWeb = Platform.OS === 'web';

type UserRole = 'student' | 'other_user' | 'business';

type ReportDetail = {
  id: string;
  reporterId: string;
  reporterName: string;
  reporterRole: UserRole;
  reportedUserId: string;
  reportedUserName: string;
  reportedUserRole: UserRole;
  reason: string;
  description?: string | null;
  createdAt: string;
};

async function getReportDetail(id: string): Promise<ReportDetail | null> {
  // Later replace with backend.
  // The current API gives reports through:
  // GET /api/admin/reports
  // GET /api/admin/reports/user/{type}/{id}
  //
  // If backend developer adds a single-report endpoint, connect it here.

  return null;
}

export default function ReportDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [report, setReport] = useState<ReportDetail | null>(null);

  useEffect(() => {
    if (!id) return;

    const loadReport = async () => {
      const result = await getReportDetail(id);
      setReport(result);
    };

    loadReport();
  }, [id]);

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

        <Text style={styles.title}>Report Details</Text>
      </View>

      {!report ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            Report details will appear here after backend connection.
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Reporter</Text>
            <Text style={styles.value}>{report.reporterName}</Text>
            <Text style={styles.subValue}>{formatRole(report.reporterRole)}</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Reported User</Text>
            <Text style={styles.value}>{report.reportedUserName}</Text>
            <Text style={styles.subValue}>{formatRole(report.reportedUserRole)}</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.detailText}>Reason: {formatReason(report.reason)}</Text>
            <Text style={styles.detailText}>
              Description: {report.description || 'No description provided.'}
            </Text>
            <Text style={styles.detailText}>Date: {formatDate(report.createdAt)}</Text>
          </View>

          <View style={styles.buttons}>
            <Pressable
              style={styles.profileButton}
              onPress={() =>
                router.push(
                  `/admin/users/${report.reporterRole}/${report.reporterId}` as any
                )
              }
            >
              <Text style={styles.profileButtonText}>Go to Reporter Profile</Text>
            </Pressable>

            <Pressable
              style={styles.profileButton}
              onPress={() =>
                router.push(
                  `/admin/users/${report.reportedUserRole}/${report.reportedUserId}` as any
                )
              }
            >
              <Text style={styles.profileButtonText}>
                Go to Reported User Profile
              </Text>
            </Pressable>
          </View>
        </>
      )}
    </ScrollView>
  );
}

function formatRole(role: UserRole) {
  if (role === 'student') return 'Student';
  if (role === 'other_user') return 'Other User';
  return 'Business';
}

function formatReason(reason: string) {
  return reason.replaceAll('_', ' ');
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
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: '#ECECF2',
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#FF0A6C',
    marginBottom: 8,
  },
  value: {
    fontSize: 18,
    fontWeight: '900',
    color: '#100525',
  },
  subValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#7A7A8C',
    marginTop: 4,
  },
  detailText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#100525',
    marginBottom: 8,
  },
  buttons: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: 12,
    marginTop: 8,
  },
  profileButton: {
    height: 50,
    borderRadius: 16,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  profileButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 28,
    borderWidth: 1,
    borderColor: '#ECECF2',
    alignItems: 'center',
  },
  emptyText: {
    color: '#7A7A8C',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
});