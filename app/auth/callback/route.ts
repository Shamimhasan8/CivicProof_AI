import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

/**
 * Auth callback (Phase 5): completes the email one-time-code / magic-link
 * exchange. Errors are surfaced as safe generic messages — no stack traces,
 * no credential material in URLs or logs.
 */
export async function GET(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get('code');
  const oauthError = searchParams.get('error_description');
  const next = searchParams.get('next') ?? '/account';

  if (!url || !key) {
    return NextResponse.redirect(origin + '/login?error=unconfigured');
  }
  if (oauthError) {
    return NextResponse.redirect(origin + '/login?error=auth_failed');
  }
  if (!code) {
    return NextResponse.redirect(origin + '/login?error=missing_code');
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        // The route handler response carries the session cookies onward.
        for (const { name, value, options } of cookiesToSet) {
          request.cookies.set(name, value);
          void options;
        }
      },
    },
  });

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(origin + '/login?error=invalid_code');
  }
  return NextResponse.redirect(origin + (next.startsWith('/') ? next : '/account'));
}
