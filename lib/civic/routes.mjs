/**
 * Canonical application routes.
 *
 * The UI is a single client-side workspace (components/civic/app.tsx) that
 * switches views by pathname. The catch-all route (app/[...slug]/page.tsx)
 * and the production smoke test (scripts/verify-production.mjs) both read
 * this list so routing and verification can never drift apart.
 *
 * Add a route here only when the workspace actually renders that view.
 */
export const CITIZEN_ROUTES = [
  '/dashboard',
  '/document-check',
  '/requirements',
  '/requirement-checker',
  '/assistant',
  '/journey',
  '/clarification',
  '/sources',
  '/docs',
  '/settings',
  '/services',
  // Judge Evidence Portal
  '/evaluation',
  '/architecture',
  '/security',
];

export function isCitizenRoute(path) {
  return CITIZEN_ROUTES.includes(path);
}
