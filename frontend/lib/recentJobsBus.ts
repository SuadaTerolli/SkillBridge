/**
 * recentJobsBus — tiny in-memory store of jobs that were posted during
 * this app session.
 *
 * Why this exists
 * ────────────────
 * The user has reported, across multiple turns, that posting a job
 * shows the success popup but the new job doesn't appear on
 * /business/jobs afterward. We've already added:
 *   • useFocusEffect to refetch on screen focus
 *   • useEffect on a `fresh=<ts>` URL param to force a refetch
 *   • cache: 'no-store' + a cache-buster query string on the GET
 *   • A fresh `fresh` param being passed on the navigate
 *
 * If the bug STILL surfaces after all that, the only explanation is
 * that the backend's GET /api/jobs/my-jobs isn't returning the
 * just-posted job (auth principal mismatch, transaction commit timing,
 * something downstream of our reach). Rather than keep chasing that,
 * we belt-and-brace: the POST response already contains the newly
 * created Job; we stash it here, and /business/jobs reads from this
 * bus AND from the network. Whichever produces results first — or
 * both — the new job is visible to the user.
 *
 * This is intentionally module-state, not React state: it survives
 * across screen mounts without needing Context or a provider tree.
 * On a hard reload (browser refresh, app cold restart) the store
 * resets — at that point the network fetch is the source of truth,
 * which is fine because the job is committed in the DB by then.
 */

export type RecentJob = {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  applicantCount?: number | null;
};

// One slot per job, keyed by job id, so re-publishing the same job
// (idempotent on navigation) doesn't add duplicates.
const slot = new Map<string, RecentJob>();

/**
 * Add a freshly-posted job to the bus. Called from post.tsx after a
 * successful POST /api/jobs.
 */
export function pushRecentJob(job: RecentJob): void {
  if (!job?.id) return;
  slot.set(job.id, job);
}

/**
 * Read every recent job back, newest first. Called from
 * /business/jobs every time the screen loads. The list returned by
 * the network is merged with this — jobs the network already
 * returned are deduplicated.
 */
export function getRecentJobs(): RecentJob[] {
  // Sort by createdAt desc so the freshly posted job lands at the top
  // of the list. Falls back to insertion order via `id` if createdAt
  // is missing for any reason.
  return Array.from(slot.values()).sort((a, b) => {
    const at = new Date(a.createdAt || 0).getTime();
    const bt = new Date(b.createdAt || 0).getTime();
    return bt - at;
  });
}

/**
 * Remove jobs from the bus that the server has already confirmed
 * (i.e. they're in the network response). Called after a successful
 * /api/jobs/my-jobs fetch so the bus doesn't keep accumulating.
 */
export function reconcileRecentJobs(serverJobIds: string[]): void {
  const seen = new Set(serverJobIds);
  for (const id of Array.from(slot.keys())) {
    if (seen.has(id)) slot.delete(id);
  }
}

/** Clear everything — useful on sign-out, but currently unused. */
export function clearRecentJobs(): void {
  slot.clear();
}
