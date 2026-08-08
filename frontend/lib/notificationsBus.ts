/**
 * Lightweight pub/sub + cache for the unread-notification count.
 *
 * The role layouts (student / other-user / business / admin) all show a
 * pink unread badge on the Notifications nav row. Each layout polls
 * /api/notifications/unread-count every 60 s, but that meant the badge
 * could lag the in-page count by up to a minute — every time the
 * notifications screen re-fetched after a toggle, the sidebar was the
 * last to know.
 *
 * This module now keeps a cached count alongside the pub/sub. Any
 * screen that fetches the unread count calls `publishUnreadCount(n)`
 * which (a) snapshots the value into module state so newly-mounted
 * components can read it INSTANTLY without their own fetch, and (b)
 * fires every listener so the sidebar updates within the same paint
 * as the page. Screens that just need a "this changed" ping (e.g.
 * after a delete) still call `emitUnreadChanged()` and let the layout
 * re-fetch.
 */
type Listener = () => void;

const listeners: Set<Listener> = new Set();
/** Last known count — null until at least one screen has fetched it. */
let cachedUnread: number | null = null;

/** Subscribe a callback. Returns an unsubscribe function. */
export function onUnreadChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Fire every subscribed callback. Safe to call when nothing is listening. */
export function emitUnreadChanged(): void {
  // Snapshot to avoid mutation-during-iteration if a listener unsubscribes
  // itself synchronously.
  for (const l of Array.from(listeners)) {
    try {
      l();
    } catch {
      // Listener errors are non-fatal — just keep firing the others.
    }
  }
}

/**
 * Last-known unread count, or `null` if no screen has fetched it yet.
 * Layouts call this on mount so the badge can paint at the same instant
 * the in-page count does, instead of waiting for the layout's own fetch
 * to come back.
 */
export function getCachedUnreadCount(): number | null {
  return cachedUnread;
}

/**
 * Stash a freshly-fetched unread count and notify subscribers. Called
 * by the notifications screen on every successful unread-count fetch
 * (and after toggle / delete actions that change the count locally).
 */
export function publishUnreadCount(n: number): void {
  if (typeof n !== 'number' || Number.isNaN(n) || n < 0) return;
  cachedUnread = n;
  emitUnreadChanged();
}

// ─── Admin sidebar badges (pending approvals + pending skills) ───
//
// Same pub/sub + cache pattern as the unread-notifications count
// above. The admin layout subscribes via onUnreadChanged() (the bus
// fires for every kind of change so layouts only need one listener)
// and reads getCachedPendingApprovals() / getCachedPendingSkills()
// to paint the badge instantly on mount instead of waiting on its
// own fetch. Screens that mutate the underlying lists (approve,
// reject, delete) call publishPendingApprovals(n) / publishPending
// Skills(n) with the fresh count so the sidebar updates within the
// same paint instead of after the next 60 s poll.

let cachedPendingApprovals: number | null = null;
let cachedPendingSkills: number | null = null;

export function getCachedPendingApprovals(): number | null {
  return cachedPendingApprovals;
}

export function publishPendingApprovals(n: number): void {
  if (typeof n !== 'number' || Number.isNaN(n) || n < 0) return;
  cachedPendingApprovals = n;
  emitUnreadChanged();
}

export function getCachedPendingSkills(): number | null {
  return cachedPendingSkills;
}

export function publishPendingSkills(n: number): void {
  if (typeof n !== 'number' || Number.isNaN(n) || n < 0) return;
  cachedPendingSkills = n;
  emitUnreadChanged();
}
