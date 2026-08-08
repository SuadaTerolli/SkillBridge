import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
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
import { prettyAlert } from '@/components/PrettyAlert';
// emitUnreadChanged is no longer needed here — every place that used to
// call it now calls publishUnreadCount instead, which both caches the
// new value AND fires the bus, so listeners react in the same paint.
import { publishUnreadCount } from '@/lib/notificationsBus';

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

export default function NotificationsScreen() {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    loadNotifications();
  }, []);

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

      const headers = { Authorization: `Bearer ${token}` };

      const res = await fetch(`${API_URL}/api/notifications`, { headers });
      if (!res.ok) throw new Error();

      const data: NotificationItem[] = await res.json();
      setNotifications(data);

      const countRes = await fetch(`${API_URL}/api/notifications/unread-count`, {
        headers,
      });

      if (countRes.ok) {
        const countData = await countRes.json();
        const count = typeof countData?.count === 'number'
          ? countData.count
          : typeof countData?.unreadCount === 'number'
          ? countData.unreadCount
          : 0;
        setUnreadCount(count);
        // Snapshot to the shared cache so the sidebar's badge updates
        // in the same paint as the in-page count — no 60 s lag.
        publishUnreadCount(count);
      }
    } catch {
      setError('Could not load notifications.');
    } finally {
      setLoading(false);
    }
  };

  /**
   * Click-to-toggle read state. The previous behaviour was unread → read
   * one-way + auto-navigate to the linked entity; the new behaviour the
   * user asked for is a pure toggle (read ↔ unread) with no navigation,
   * so accidentally tapping a row can always be undone by tapping again.
   *
   * Optimistic update first so the badge counter shifts the instant the
   * user taps; the network call is best-effort. The unread badge bus
   * fires either way so the sidebar number stays in sync.
   */
  const toggleRead = async (item: NotificationItem) => {
    const newIsRead = !item.isRead;
    // Compute the new count from the current closure value BEFORE any
    // setState call. Previously this math + publishUnreadCount lived
    // inside a `setUnreadCount((prev) => …)` updater function — React
    // runs that updater during state reconciliation, and the bus then
    // synchronously fires the StudentLayout listener which calls
    // setUnread() on the parent mid-render. That triggered the
    // "Cannot update a component (`StudentLayout`) while rendering a
    // different component (`NotificationsScreen`)" warning. Hoisting
    // the bus call out of the updater keeps the side-effect in the
    // event handler where it belongs.
    const nextCount = newIsRead
      ? Math.max(unreadCount - 1, 0)
      : unreadCount + 1;
    setNotifications((prev) =>
      prev.map((n) => (n.id === item.id ? { ...n, isRead: newIsRead } : n))
    );
    setUnreadCount(nextCount);
    // publishUnreadCount already calls emitUnreadChanged() internally —
    // a separate emit on top of it would just fire every listener twice.
    publishUnreadCount(nextCount);

    try {
      const token = await getToken();
      const headers: Record<string, string> = token
        ? { Authorization: `Bearer ${token}` }
        : {};
      await fetch(`${API_URL}/api/notifications/${item.id}/toggle-read`, {
        method: 'PUT',
        headers,
      });
    } catch {
      // Swallow — optimistic update stays. If the server is offline
      // the next refresh will reconcile the local state.
    }
  };

  /**
   * Wipe every READ notification the user currently has. Used by the
   * "Delete all read" button in the page header — clears out the
   * already-handled rows so the page shows only the things the user
   * still hasn't seen. We confirm first because there's no undo on
   * the server side. The unread badge count doesn't change (we only
   * touched read rows).
   */
  const deleteAllRead = async () => {
    const proceed = await prettyAlert({
      title: 'Delete all read?',
      message:
        'This cannot be undone — every already-read notification will be removed permanently. Unread notifications stay.',
      kind: 'warning',
      confirm: true,
      okText: 'Delete',
      cancelText: 'Keep',
    });
    if (!proceed) return;

    try {
      const token = await getToken();
      if (!token) return;
      // Backend route /api/notifications/read deletes every READ row
      // for the caller. Already wired in NotificationController.
      const res = await fetch(`${API_URL}/api/notifications/read`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok && res.status !== 204) {
        throw new Error('Could not delete read notifications.');
      }
      // Locally drop read rows so the page updates without a roundtrip.
      setNotifications((prev) => prev.filter((n) => !n.isRead));
      // unreadCount is unchanged — we only deleted read rows.
    } catch (err: any) {
      await prettyAlert({
        title: "Couldn't delete",
        message: err?.message || 'Could not delete read notifications.',
        kind: 'error',
      });
    }
  };

  /**
   * Accept / decline a job request the business sent us.
   *
   * Calls PUT /api/jobs/job-requests/{id}/respond which marks the
   * request and (on accept) creates the application linking the
   * student to the job. The notification itself stays in the list
   * but its referenceType flips to APPLICATION afterwards.
   */
  const respondToJobRequest = async (
    requestId: string,
    accept: boolean,
  ) => {
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch(
        `${API_URL}/api/jobs/job-requests/${requestId}/respond`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ accept }),
        },
      );
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(txt || 'Could not respond to the request.');
      }
      // Reload so the request disappears from the list once handled.
      await loadNotifications();
      await prettyAlert({
        title: accept ? 'Request accepted' : 'Request declined',
        message: accept
          ? "We've added it to your applications."
          : "We've let the business know.",
        kind: accept ? 'success' : 'info',
      });
    } catch (err: any) {
      await prettyAlert({
        title: "Couldn't respond",
        message: err?.message || 'Could not respond to the request.',
        kind: 'error',
      });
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

    // Both "no notifications" and a fetch error render as the same
    // contextual empty state — no hard "Retry" pink button, just a quiet
    // underlined Refresh link below.
    if (error || notifications.length === 0) {
      return (
        <View style={styles.emptyBox}>
          <Ionicons name="notifications-outline" size={34} color="#FF0A6C" />
          <Text style={styles.emptyTitle}>No notifications yet</Text>
          <Text style={styles.emptySub}>
            New activity — application updates, messages, reviews — will
            show up here.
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
            <NotificationCard
              key={item.id}
              item={item}
              onPress={() => toggleRead(item)}
              onRespondToRequest={respondToJobRequest}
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
          <NotificationCard
            item={item}
            onPress={() => toggleRead(item)}
            onRespondToRequest={respondToJobRequest}
          />
        )}
      />
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.page}>
        {/* Same chip + title + subtitle pattern as the business pages
            (e.g. /business/jobs) — keeps the whole app in one visual
            family across both web and mobile. */}
        <View style={styles.headerStrip}>
          <View style={styles.headerChip}>
            <Ionicons
              name="notifications-outline"
              size={12}
              color="#FF0A6C"
            />
            <Text style={styles.headerChipText}>Activity</Text>
          </View>

          <View style={styles.titleRow}>
            <Text style={styles.title}>Notifications</Text>

            {unreadCount > 0 && (
              <View style={styles.countBadge}>
                <Text style={styles.countText}>{unreadCount}</Text>
              </View>
            )}

            {/* Delete-all-read sits at the far right of the title
                row. Only meaningful when at least one ALREADY-READ
                row exists, so we hide it otherwise to keep the header
                tidy. */}
            {notifications.some((n) => n.isRead) ? (
              <Pressable
                style={({ pressed }) => [
                  styles.headerDeleteBtn,
                  pressed && { opacity: 0.85 },
                ]}
                onPress={deleteAllRead}
              >
                <Ionicons name="trash-outline" size={13} color="#FFFFFF" />
                <Text style={styles.headerDeleteText}>
                  Delete all read
                </Text>
              </Pressable>
            ) : null}
          </View>

        </View>

        {/* Read/unread explainer — same pink-on-pink helper card the
            admin notifications page uses. The previous grey subtitle
            was redundant; this card carries the only explanation now. */}
        <View style={styles.helperCard}>
          <Ionicons name="information-circle" size={18} color="#FF0A6C" />
          <Text style={styles.helperText}>
            Tap any notification to switch it between{' '}
            <Text style={styles.helperBold}>read</Text> and{' '}
            <Text style={styles.helperBold}>unread</Text>. The state is shown
            at the end of each row.
          </Text>
        </View>

        {renderContent()}
      </View>
    </SafeAreaView>
  );
}

function NotificationCard({
  item,
  onPress,
  onRespondToRequest,
}: {
  item: NotificationItem;
  onPress: () => void;
  /** Called when the user taps Accept / Decline on a JOB_REQUEST. */
  onRespondToRequest: (requestId: string, accept: boolean) => void;
}) {
  const isJobRequest =
    (item.referenceType || '').toUpperCase() === 'JOB_REQUEST'
    && !!item.referenceId;

  return (
    <Pressable
      style={[styles.card, !item.isRead && styles.cardUnread]}
      onPress={onPress}
    >
      <View style={styles.iconCircle}>
        <Ionicons name={getIcon(item.type)} size={20} color="#FF0A6C" />
      </View>

      <View style={styles.cardText}>
        <Text style={styles.cardTitle}>{item.title}</Text>
        <Text style={styles.message}>{item.message}</Text>
        <Text style={styles.time}>{formatTime(item.createdAt)}</Text>

        {/* Inline Accept / Decline buttons for job requests so the
            student can act on them directly from the notification
            list — no separate "requests inbox" page needed. */}
        {isJobRequest ? (
          <View style={styles.requestActions}>
            <Pressable
              style={({ pressed }) => [
                styles.requestAccept,
                pressed && { opacity: 0.85 },
              ]}
              onPress={(e) => {
                e.stopPropagation();
                onRespondToRequest(item.referenceId as string, true);
              }}
            >
              <Ionicons name="checkmark" size={14} color="#FFFFFF" />
              <Text style={styles.requestAcceptText}>Accept</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.requestDecline,
                pressed && { opacity: 0.85 },
              ]}
              onPress={(e) => {
                e.stopPropagation();
                onRespondToRequest(item.referenceId as string, false);
              }}
            >
              <Ionicons name="close" size={14} color="#FF0A6C" />
              <Text style={styles.requestDeclineText}>Decline</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* Read / Unread chip — at the END of the row (right edge), per
          user request. Green for read (checkmark), pink for unread
          (small dot). Same colour palette used across every role. */}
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
  const value = type.toUpperCase();

  if (value.includes('JOB')) return 'briefcase-outline';
  if (value.includes('PROFILE')) return 'heart-outline';
  if (value.includes('MESSAGE')) return 'chatbubble-outline';
  if (value.includes('REQUEST')) return 'people-outline';
  if (value.includes('APPLICATION')) return 'briefcase-outline';
  if (value.includes('PAYMENT')) return 'card-outline';
  if (value.includes('ACCOUNT')) return 'person-outline';

  return 'notifications-outline';
}

function formatTime(date: string) {
  const created = new Date(date).getTime();
  const now = Date.now();
  const diff = Math.max(now - created, 0);

  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} minutes ago`;
  if (hours < 24) return `${hours} hours ago`;
  if (days < 7) return `${days} days ago`;

  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const styles = StyleSheet.create({
  // Pink page bg to match the rest of the app — was a flat white pane
  // that stuck out next to the pink Jobs / Recommendations screens.
  safe: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  // Page sizing matched to the Recommendations screen — same
  // maxWidth, same horizontal padding, same paddingTop. Keeps the
  // two pages visually consistent at all viewport sizes.
  page: {
    flex: 1,
    width: '100%',
    maxWidth: isWeb ? 1280 : undefined,
    alignSelf: 'center',
    paddingHorizontal: isWeb ? 32 : 14,
    paddingTop: 10,
  },

  // Compact circular back button, sized to match the Recommendations
  // page exactly. Tighter marginBottom so the title sits right under
  // the chevron — same rhythm as the rest of the student screens.
  backButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EDEDF3',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },

  // Same chip + title + subtitle family as the business pages.
  // Replaces the old "huge title at the very top" layout.
  headerStrip: {
    gap: 8,
    marginBottom: 14,
  },
  headerChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  headerChipText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 11,
  },
  subtitle: {
    fontSize: 13,
    color: '#6B7280',
    lineHeight: 19,
    fontWeight: '600',
  },

  // Title row sits just under the chip. Same row holds the optional
  // unread badge + "Delete all unread" affordance on the right.
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },

  title: {
    fontSize: isWeb ? 28 : 22,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 0,
    textAlign: 'left',
  },

  countBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 7,
  },

  countText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },

  // Solid-pink Delete-all-unread button. Sits at the right edge of the
  // header so the destructive action is visually distinct from the
  // benign elements (title, count badge) on the left.
  headerDeleteBtn: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#FF0A6C',
  },
  headerDeleteText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 11,
    letterSpacing: 0.2,
    textTransform: 'uppercase',
  },

  // Pink-tinted explanation banner. Shown right under the title so
  // first-time visitors learn the tap-to-toggle rule before they try
  // to click anything. Bold "read"/"unread" inside the sentence makes
  // the key terms scan-readable.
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
    marginBottom: 12,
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

  // Read / Unread state badge at the end of every notification row.
  // Two visual variants:
  //   - Unread → pink-filled pill, white text. Stands out so the user
  //     spots the actionable rows.
  //   - Read   → light-grey pill, muted text. Calmer, signals "done".
  // Read/Unread chip family — matches /admin/notifications. Green
  // pill with checkmark for "Read", pink pill with dot for "Unread".
  // Same colours + same shape so the visual family is consistent.
  stateBadge: {
    // Anchored to the top-right of the card so the read/unread status
    // sits at the END of the row, not under the message body.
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
  stateBadgeTextRead: {
    color: '#16A34A',
    fontSize: 11,
    fontWeight: '900',
  },
  stateBadgeTextUnread: {
    color: '#FF0A6C',
    fontSize: 11,
    fontWeight: '900',
  },

  // Pink helper card — copy-pasted family from /admin/notifications
  // so the explanation reads the same across user types.
  helperCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD1E3',
    marginBottom: 14,
  },
  helperText: {
    flex: 1,
    color: '#5B1B3C',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },
  helperBold: {
    color: '#FF0A6C',
    fontWeight: '900',
  },

  list: {
    paddingBottom: 100,
    gap: 12,
  },

  webList: {
    paddingBottom: 100,
    gap: 12,
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    gap: 16,
    alignItems: 'flex-start',
    minHeight: 108,
  },

  cardUnread: {
    backgroundColor: '#FFF0F6',
    borderColor: '#FFF0F6',
  },

  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },

  cardText: {
    flex: 1,
  },

  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#101828',
    marginBottom: 6,
  },

  message: {
    fontSize: 14,
    lineHeight: 21,
    color: '#4A5565',
    marginBottom: 8,
  },

  time: {
    fontSize: 12,
    color: '#4A5565',
  },

  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF0A6C',
    marginTop: 2,
  },

  /* ── Job request inline Accept / Decline buttons ───────────── */
  requestActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    alignItems: 'center',
  },
  requestAccept: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#FF0A6C',
  },
  requestAcceptText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '900',
  },
  requestDecline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  requestDeclineText: {
    color: '#FF0A6C',
    fontSize: 12,
    fontWeight: '900',
  },

  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },

  emptyTitle: {
    fontSize: 15,
    color: '#4A5565',
    fontWeight: '700',
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
  },

  centerText: {
    marginTop: 8,
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
  },

  errorText: {
    fontSize: 12,
    color: '#DC2626',
    textAlign: 'center',
    marginBottom: 12,
  },

  // Helper text shown under the empty-state title so the user knows
  // what would appear here when there's activity.
  emptySub: {
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
    maxWidth: 280,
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
});