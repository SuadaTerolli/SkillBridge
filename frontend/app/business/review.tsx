/**
 * /business/review — business-side "leave a review for a worker" page.
 *
 * Web keeps the existing in-page review modal (it fits well on a wide
 * viewport). Mobile routes here so the cramped popup is replaced by a
 * dedicated full-screen page — matching the pattern the student and
 * other-user roles already use.
 *
 * The actual form lives in components/ReviewScreen — it reads the
 * target user via query string + `viewer=business` so it knows to
 * fetch the completed jobs from /api/users/{type}/{id}/completed-jobs
 * (the business endpoint) rather than the worker's my-applications.
 */
import ReviewScreen from '@/components/ReviewScreen';

export default function BusinessReview() {
  return <ReviewScreen />;
}
