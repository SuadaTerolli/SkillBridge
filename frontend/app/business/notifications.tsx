import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { emitUnreadChanged } from '@/lib/notificationsBus';
import { prettyAlert } from '@/components/PrettyAlert';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

type NotificationItem = {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  referenceType: string | null;
  referenceId: string | null;
  createdAt: string;
};

export default function BusinessNotificationsScreen() {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    loadNotifications();
  }, []);

  // Reads the live Supabase session token. Returns null when the user is
  // signed out — callers gate accordingly. Drops the previous hardcoded
  // sentinel that 401'd every authenticated call.
  const getToken = async () => getAccessToken();

  const loadNotifications = async () => {
    try {
      setLoading(true);
      setError('');

      const token = await getToken();
      if (!token) {
        setError('Please sign in to see your notifications.');
        return;
      }

      const headers = {
        Authorization: `Bearer ${token}`,
      };

      const response = await fetch(`${API_URL}/api/notifications`, {
        headers,
      });

      if (!response.ok) {
        throw new Error('Failed to load notifications');
      }

      const data: NotificationItem[] = await response.json();
      setNotifications(data);

      const countResponse = await fetch(
        `${API_URL}/api/notifications/unread-count`,
        {
          headers,
        }
      );

      if (countResponse.ok) {
        const countData = await countResponse.json();
        setUnreadCount(countData?.count ?? 0);
      }
    } catch (err) {
      console.log('Notifications error:', err);
      setError('Could not load notifications.');
    } finally {
      setLoading(false);
    }
  };

  /**
   * Tap-to-toggle behaviour shared with every other role's notifications
   * page: the row flips between read ↔ unread, with no navigation. Lets
   * users undo an accidental tap without losing the row.
   */
  const toggleRead = async (item: NotificationItem) => {
    const newIsRead = !item.isRead;

    setNotifications((prev) =>
      prev.map((n) => (n.id === item.id ? { ...n, isRead: newIsRead } : n))
    );
    setUnreadCount((prev) =>
      newIsRead ? Math.max(prev - 1, 0) : prev + 1
    );
    emitUnreadChanged();

    try {
      const token = await getToken();
      await fetch(`${API_URL}/api/notifications/${item.id}/toggle-read`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (err) {
      console.log('Toggle notification read error:', err);
    }
  };

  /** "Delete all read" — wipes every already-read row for this user.
   *  Unread rows are left alone, and the unread badge count doesn't
   *  change as a result. */
  const deleteAllRead = async () => {
    const proceed = await prettyAlert({
      title: 'Delete all read?',
      message: 'This cannot be undone — every already-read notification will be removed permanently. Unread notifications stay.',
      kind: 'warning',
      confirm: true,
      okText: 'Delete',
      cancelText: 'Keep',
    });
    if (!proceed) return;

    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch(`${API_URL}/api/notifications/read`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok && res.status !== 204) {
        throw new Error('Could not delete read notifications.');
      }
      // Locally drop read rows; unreadCount stays as-is.
      setNotifications((prev) => prev.filter((n) => !n.isRead));
    } catch (err: any) {
      await prettyAlert({
        title: "Couldn't delete",
        message: err?.message || 'Could not delete read notifications.',
        kind: 'error',
      });
    }
  };

  const markAllAsRead = async () => {
    try {
      setMarkingAll(true);

      const token = await getToken();

      const response = await fetch(`${API_URL}/api/notifications/read-all`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error('Failed to mark all as read');
      }

      setNotifications((prev) =>
        prev.map((notification) => ({
          ...notification,
          isRead: true,
        }))
      );

      setUnreadCount(0);
      // Make every subscribed sidebar refetch right now.
      emitUnreadChanged();
    } catch (err) {
      console.log('Mark all read error:', err);
    } finally {
      setMarkingAll(false);
    }
  };


  const renderContent = () => {
    if (loading) {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#FF0A6C" />
          <Text style={styles.centerText}>Loading notifications...</Text>
        </View>
      );
    }

    // Empty OR error → one contextual empty state with a quiet refresh link.
    if (error || notifications.length === 0) {
      return (
        <View style={styles.emptyBox}>
          <Ionicons name="notifications-outline" size={36} color="#FF0A6C" />
          <Text style={styles.emptyTitle}>No notifications yet</Text>
          <Text style={styles.emptySub}>
            Application updates, job postings finishing up, and reviews
            will appear here.
          </Text>
          <Pressable style={styles.refreshLink} onPress={loadNotifications}>
            <Text style={styles.refreshLinkText}>Refresh</Text>
          </Pressable>
        </View>
      );
    }

    if (isWeb) {
      return (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.webList}
        >
          {notifications.map((item) => (
            <NotificationRow
              key={item.id}
              item={item}
              onPress={() => toggleRead(item)}
            />
          ))}
        </ScrollView>
      );
    }

    return (
      <FlatList
        data={notifications}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <NotificationRow item={item} onPress={() => toggleRead(item)} />
        )}
      />
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.page}>
        <View style={styles.card}>
          <View style={styles.titleRow}>
            <View style={styles.titleLeft}>
              <Text style={styles.title}>Notifications</Text>

              {unreadCount > 0 && (
                <View style={styles.countBadge}>
                  <Text style={styles.countText}>{unreadCount}</Text>
                </View>
              )}
            </View>

            {/* Split conditions: "Mark all read" only makes sense when
                there's at least one UNREAD row; "Delete all read" only
                makes sense when there's at least one already-READ row.
                Wrap in headerActions only if at least one button is
                visible so the strip doesn't render as an empty
                container. */}
            {(unreadCount > 0 || notifications.some((n) => n.isRead)) && (
              <View style={styles.headerActions}>
                {unreadCount > 0 && (
                  <Pressable
                    style={styles.markAllButton}
                    onPress={markAllAsRead}
                    disabled={markingAll}
                  >
                    {markingAll ? (
                      <ActivityIndicator color="#FF0A6C" />
                    ) : (
                      <Text style={styles.markAllText}>Mark all read</Text>
                    )}
                  </Pressable>
                )}
                {notifications.some((n) => n.isRead) && (
                  <Pressable
                    style={({ pressed }) => [
                      styles.deleteUnreadButton,
                      pressed && { opacity: 0.85 },
                    ]}
                    onPress={deleteAllRead}
                  >
                    <Ionicons name="trash-outline" size={13} color="#FFFFFF" />
                    <Text style={styles.deleteUnreadText}>
                      Delete all read
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>

          {/* Tap-to-toggle explanation. Sits above the list so the rule
              is visible before the user interacts with a row. */}
          <View style={styles.explainBanner}>
            <Ionicons
              name="information-circle"
              size={16}
              color="#FF0A6C"
            />
            <Text style={styles.explainText}>
              Tap a notification to switch it between{' '}
              <Text style={styles.explainBold}>read</Text> and{' '}
              <Text style={styles.explainBold}>unread</Text>. The state
              shows at the end of each row.
            </Text>
          </View>

          {renderContent()}
        </View>
      </View>
    </SafeAreaView>
  );
}

function NotificationRow({
  item,
  onPress,
}: {
  item: NotificationItem;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.notificationRow, !item.isRead && styles.unreadRow]}
      onPress={onPress}
    >
      <View style={styles.iconCircle}>
        <Ionicons name={getIcon(item.type)} size={20} color="#FF0A6C" />
      </View>

      <View style={styles.notificationText}>
        <Text style={styles.notificationTitle}>{item.title}</Text>
        <Text style={styles.notificationMessage}>{item.message}</Text>
        <Text style={styles.notificationDate}>{formatDateTime(item.createdAt)}</Text>
      </View>

      {/* Read / Unread chip — at the END of the row (right edge) per
          user spec. Green for read (checkmark), pink for unread (small
          dot). Same palette + shape as the student notifications page
          so the visual family is consistent across every role. */}
      {item.isRead ? (
        <View style={[styles.stateBadge, styles.stateBadgeRead]}>
          <Ionicons name="checkmark" size={12} color="#16A34A" />
          <Text style={styles.stateBadgeTextRead}>Read</Text>
        </View>
      ) : (
        <View style={[styles.stateBadge, styles.stateBadgeUnread]}>
          <View style={styles.stateBadgeUnreadDot} />
          <Text style={styles.stateBadgeTextUnread}>Unread</Text>
        </View>
      )}
    </Pressable>
  );
}

function getIcon(type: string): keyof typeof Ionicons.glyphMap {
  const normalized = type?.toUpperCase();

  if (normalized.includes('JOB')) return 'briefcase-outline';
  if (normalized.includes('PAYMENT')) return 'card-outline';
  if (normalized.includes('ACCOUNT')) return 'person-circle-outline';
  if (normalized.includes('APPLICATION')) return 'document-text-outline';

  return 'notifications-outline';
}

function formatDateTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString();
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  // Page chrome now matches student / other-user notifications:
  // same maxWidth, same per-platform horizontal padding, same top
  // pad. Previously this page used `padding: 35:18` and `maxWidth:
  // 1100`, which gave the business notifications page a noticeably
  // different canvas width and a mobile title that towered over the
  // other roles. Unified here so the three notifications screens
  // read as one design family.
  page: {
    flex: 1,
    backgroundColor: '#FFF7FB',
    width: '100%',
    maxWidth: isWeb ? 1280 : undefined,
    alignSelf: 'center',
    paddingHorizontal: isWeb ? 32 : 14,
    paddingTop: 10,
  },
  card: {
    width: '100%',
    flex: 1,
    backgroundColor: 'transparent',
    padding: 0,
    gap: 14,
  },
  titleRow: {
    flexDirection: isWeb ? 'row' : 'column',
    justifyContent: 'space-between',
    alignItems: isWeb ? 'center' : 'flex-start',
    gap: 14,
    marginBottom: 22,
  },
  titleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  // Sized to match student / other-user notifications: 28 web, 22
  // mobile (was 30 unconditional). On a phone the old 30 px title
  // looked oversized next to the 22 px the other roles use.
  title: {
    fontSize: isWeb ? 28 : 22,
    fontWeight: '900',
    color: '#100525',
  },
  // Count badge sized to match student / other-user (24×24 / radius
  // 12). Old 28×28 / 14 made the badge dominate the header.
  countBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  countText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 13,
  },
  markAllButton: {
    borderWidth: 1,
    borderColor: '#FF0A6C',
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: 14,
  },
  markAllText: {
    color: '#FF0A6C',
    fontWeight: '900',
  },
  // Group the two right-aligned actions ("Mark all read" + "Delete all
  // unread") in one row so the header stays visually balanced even on
  // narrow widths.
  headerActions: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  // Solid pink — destructive action, distinct from the outline of
  // "Mark all read".
  deleteUnreadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#FF0A6C',
  },
  deleteUnreadText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 0.2,
    textTransform: 'uppercase',
  },
  // Pink-tinted information banner explaining the click-to-toggle rule.
  explainBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 4,
  },
  explainText: {
    flex: 1,
    color: '#5B1B3C',
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
  },
  explainBold: {
    color: '#FF0A6C',
    fontWeight: '900',
  },
  // Read / Unread chip — at the END of the row (right edge) instead
  // of below the text. Matches the student / other-user / admin
  // notifications colours so the family reads as one app:
  //   • Read   → soft green pill with checkmark
  //   • Unread → soft pink pill with a solid-pink dot
  stateBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  stateBadgeRead: {
    backgroundColor: '#E8F9EF',
    borderWidth: 1,
    borderColor: '#A7E3BD',
  },
  stateBadgeUnread: {
    backgroundColor: '#FFE4EE',
    borderWidth: 1,
    borderColor: '#FFB8D2',
  },
  stateBadgeUnreadDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
    backgroundColor: '#FF0A6C',
  },
  stateBadgeTextRead: { color: '#16A34A', fontSize: 11, fontWeight: '900' },
  stateBadgeTextUnread: { color: '#FF0A6C', fontSize: 11, fontWeight: '900' },
  center: {
    flex: 1,
    minHeight: 300,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerText: {
    marginTop: 10,
    color: '#777',
    fontWeight: '700',
  },
  errorText: {
    color: '#D80000',
    fontWeight: '800',
    marginBottom: 12,
  },
  // Sub-line under the empty title so users know what would show here.
  emptySub: {
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
    maxWidth: 300,
    lineHeight: 17,
  },
  // Quiet underlined link in place of a heavy pink "Retry" button.
  refreshLink: {
    marginTop: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  refreshLinkText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 12,
    textDecorationLine: 'underline',
  },
  emptyBox: {
    flex: 1,
    minHeight: 300,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  // Unified with student / other-user notifications (was 16/800
  // `#777`, those use 15/700 `#4A5565`). Same screen across roles
  // now reads as the same design family.
  emptyTitle: {
    color: '#4A5565',
    fontWeight: '700',
    fontSize: 15,
  },
  webList: {
    gap: 12,
    paddingBottom: 30,
  },
  list: {
    gap: 12,
    paddingBottom: 30,
  },
  notificationRow: {
    flexDirection: 'row',
    // alignItems: 'flex-start' so the right-side state pill anchors to
    // the top of the row when the message line wraps.
    alignItems: 'flex-start',
    gap: 14,
    // Read state: plain white so the row reads as "you've already
    // seen this". Unread overrides via `unreadRow` below.
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 18,
    padding: 15,
    marginBottom: isWeb ? 0 : 12,
  },
  unreadRow: {
    backgroundColor: '#FFF0F6',
    borderColor: '#FFD0E2',
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notificationText: {
    flex: 1,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  notificationTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 5,
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#FF0A6C',
  },
  notificationMessage: {
    marginTop: 5,
    color: '#555',
    fontWeight: '600',
    lineHeight: 21,
  },
  notificationDate: {
    marginTop: 8,
    color: '#888',
    fontSize: 12,
    fontWeight: '700',
  },
});