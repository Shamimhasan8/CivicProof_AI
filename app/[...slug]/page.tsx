import { notFound } from 'next/navigation';
import CivicApp from '@/components/civic/app';
import { isCitizenRoute } from '@/lib/civic/routes.mjs';

/**
 * Catch-all for the citizen workspace. The UI is a single client-side app
 * that renders one view per pathname, so direct URLs, browser refresh and
 * external links must reach this page. Only routes the workspace actually
 * renders (lib/civic/routes.mjs) are served; every other path calls
 * notFound() so unknown URLs return a genuine 404 instead of a 200 page.
 */
export default async function CatchAllPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params;
  const path = '/' + (slug ?? []).join('/');
  if (!isCitizenRoute(path)) notFound();
  return <CivicApp />;
}
