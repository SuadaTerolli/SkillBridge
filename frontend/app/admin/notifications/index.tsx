import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { emitUnreadChanged } from '@/lib/notificationsBus';

const isWeb = Platform.OS === 'web';

/**
 * /admin/notifications
 *
 * Behaviour:
 *   • Newest first.
 *   • Tap a notification → it FLIPS between read and unread. Tap again to
 *     toggle back. Lets admins undo an accidental click without losing
 *     the row.
 *   • Read notifications auto-delete on the server 30 days after the
 *     admin marked them read (see NotificationCleanupScheduler). No
 *     client-side timer — the previous 24h localStorage sweep was the
 *     source of the "they're still there!" bug because it relied on the
 *     admin actually opening the page to fire, and the server never
 *     deleted anything.
 *   • A "Delete all unread" button at the top wipes every unread row
 *     for this admin only (notifications are already per-admin in the
 *     database — see NotificationServiceImpl.sendToAllAdminsWithPermission
 *     which fans out one row per admin).
 */

type AdminNotification = {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
};

async function getAdminNotifications(): Promise<AdminNotification[]> {
  const token = await getAccessToken();
  if (!token) return [];
  const res = await fetch(`${API_BASE_URL}/api/notifications`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return [];
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : []).map((r: any) => ({
    id: r.id,
    title: r.title ?? '',
    message: r.message ?? '',
    isRead: !!r.isRead,
    createdAt: r.createdAt ?? '',
  }));
}

async function toggleReadOnServer(id: string) {
  const token = await getAccessToken();
  if (!token) return;
  await fetch(`${API_BASE_URL}/api/notifications/${id}/toggle-read`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
}

async function deleteAllReadOnServer() {
  const token = await getAccessToken();
  if (!token) return false;
  const res = await fetch(`${API_BASE_URL}/api/notifications/read`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
  return !!res && (res.ok || res.status === 204);
}

export default function AdminNotificationsScreen() {
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [loading, setLoading] = useState(true);

  /** Fetch from server + sort newest-first. */
  const reload = useCallback(async () => {
    const fetched = await getAdminNotifications();
    fetched.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    setNotifications(fetched);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      await reload();
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  /** Tap handler — optimistic toggle, then call the backend. */
  const onTapNotification = (n: AdminNotification) => {
    const newIsRead = !n.isRead;
    setNotifications((prev) =>
      prev.map((x) => (x.id === n.id ? { ...x, isRead: newIsRead } : x)),
    );
    // Update the sidebar badge immediately.
    emitUnreadChanged();
    toggleReadOnServer(n.id);
  };

  /** Delete all read — wipes every already-read row for this admin.
   *  Unread rows are left alone, so the sidebar unread badge doesn't
   *  need to change. Confirms on web. */
  const onDeleteAllRead = async () => {
    const proceed =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.confirm(
            'Delete all read notifications? This cannot be undone. Unread notifications will stay.',
          )
        : true;
    if (!proceed) return;
    const ok = await deleteAllReadOnServer();
    if (!ok) {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.alert('Could not delete read notifications.');
      }
      return;
    }
    // Drop the already-read rows locally. Unread count is unchanged
    // (we only touched read rows), so no badge refresh is needed.
    setNotifications((prev) => prev.filter((n) => !n.isRead));
  };

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerRow}>
        <Text style={styles.title}>Notifications</Text>

        <View style={styles.headerRight}>
          <View style={styles.badge}>
            <Ionicons name="notifications-outline" size={17} color="#FF0A6C" />
            <Text style={styles.badgeText}>{unreadCount} unread</Text>
          </View>

          {notifications.some((n) => n.isRead) ? (
            <Pressable
              style={({ pressed }) => [
                styles.deleteUnreadButton,
                pressed && { opacity: 0.85 },
              ]}
              onPress={onDeleteAllRead}
            >
              <Ionicons name="trash-outline" size={14} color="#FFFFFF" />
              <Text style={styles.deleteUnreadText}>Delete all read</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Tap-to-toggle explanation. Pink-on-white to match the rest of the
          admin UI; bold "read" / "unread" terms make the key words scan. */}
      <View style={styles.helperCard}>
        <Ionicons name="information-circle" size={18} color="#FF0A6C" />
        <Text style={styles.helperText}>
          Tap any notification to switch it between{' '}
          <Text style={styles.helperBold}>read</Text> and{' '}
          <Text style={styles.helperBold}>unread</Text>. The state is shown
          at the end of each row. Read notifications are automatically
          removed 30 days after you mark them read.
        </Text>
      </View>

      <View style={styles.list}>
        {loading ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator size="large" color="#FF0A6C" />
            <Text style={styles.emptyText}>Loading notifications...</Text>
          </View>
        ) : notifications.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="notifications-off-outline" size={36} color="#FF0A6C" />
            <Text style={styles.emptyText}>No notifications.</Text>
          </View>
        ) : (
          notifications.map((notification) => (
            <Pressable
              key={notification.id}
              onPress={() => onTapNotification(notification)}
              style={({ pressed }) => [
                styles.notificationRow,
                !notification.isRead && styles.unreadRow,
                pressed && { opacity: 0.85 },
              ]}
            >
              <View style={styles.iconBox}>
                <Ionicons
                  name={
                    notification.isRead
                      ? 'notifications-outline'
                      : 'notifications'
                  }
                  size={22}
                  color="#FF0A6C"
                />
              </View>

              <View style={styles.notificationInfo}>
                <Text style={styles.notificationTitle} numberOfLines={2}>
                  {notification.title}
                </Text>

                <Text style={styles.message}>{notification.message}</Text>

                <Text style={styles.date}>
                  {formatDateTime(notification.createdAt)}
                </Text>
              </View>

              {/* Read/Unread chip — anchored to the right end of the row,
                  opposite the icon + text. Visually distinct so the state
                  is obvious at a glance. */}
              {notification.isRead ? (
                <View style={[styles.statusChip, styles.statusChipRead]}>
                  <Ionicons name="checkmark" size={12} color="#16A34A" />
                  <Text style={styles.statusChipReadText}>Read</Text>
                </View>
              ) : (
                <View style={[styles.statusChip, styles.statusChipUnread]}>
                  <View style={styles.unreadDot} />
                  <Text style={styles.statusChipUnreadText}>Unread</Text>
                </View>
              )}
            </Pressable>
          ))
        )}
      </View>
    </ScrollView>
  );
}

function formatDateTime(date: string) {
  if (!date) return '-';

  return new Date(date).toLocaleString(undefined, {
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
    flexDirection: isWeb ? 'row' : 'column',
    alignItems: isWeb ? 'center' : 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 14,
  },

  title: {
    fontSize: isWeb ? 30 : 26,
    fontWeight: '900',
    color: '#100525',
  },

  // Right cluster: unread-count badge + (when unread > 0) Delete button.
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },

  badge: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFE1EC',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  badgeText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#FF0A6C',
  },

  // Solid-pink destructive button. Distinct from the soft pink-tinted
  // unread badge to its left.
  deleteUnreadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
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

  // Explanation banner. Same visual family as other admin info banners
  // so it reads as native to the rest of the surface.
  helperCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD1E3',
    marginBottom: 18,
  },
  helperText: {
    flex: 1,
    color: '#5B1B3C',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },
  // Strong pink bold inside the helper sentence so the key terms stand
  // out without the whole line being a wall of bold.
  helperBold: {
    color: '#FF0A6C',
    fontWeight: '900',
  },

  list: {
    gap: 12,
  },

  notificationRow: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#ECECF2',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },

  unreadRow: {
    borderColor: '#FFB8D2',
    backgroundColor: '#FFF9FC',
  },

  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },

  notificationInfo: {
    flex: 1,
  },

  notificationTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 5,
  },

  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
    backgroundColor: '#FF0A6C',
  },

  message: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7A7A8C',
    lineHeight: 19,
    marginBottom: 9,
  },

  date: {
    fontSize: 12,
    fontWeight: '800',
    color: '#9CA3AF',
  },

  // Right-side status chip — fixed alignment so it doesn't crowd the row
  // contents.
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  statusChipRead: {
    backgroundColor: '#E8F9EF',
    borderWidth: 1,
    borderColor: '#A7E3BD',
  },
  statusChipReadText: { color: '#16A34A', fontSize: 11, fontWeight: '900' },
  statusChipUnread: {
    backgroundColor: '#FFE4EE',
    borderWidth: 1,
    borderColor: '#FFB8D2',
  },
  statusChipUnreadText: { color: '#FF0A6C', fontSize: 11, fontWeight: '900' },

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
});
