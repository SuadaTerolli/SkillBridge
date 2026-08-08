/**
 * /business/report — business-side report screen.
 *
 * The web build shows the report flow as an in-page modal (it looks
 * great there and keeps the user on the worker's profile page). On
 * mobile that modal was cramped, so the business-side detail page
 * routes here instead — the same dedicated full-screen page that the
 * student and other-user roles already use.
 *
 * The actual form lives in components/ReportScreen — it reads the
 * target via query string and posts to /api/reports.
 */
import ReportScreen from '@/components/ReportScreen';

export default function BusinessReport() {
  return <ReportScreen />;
}
