import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

/**
 * Auth callback (Phase 5): completes the email one-time-code / magic-link
 * exchange. Errors are surfaced as safe generic messages — no stack traces,
 * no credential material in URLs or logs.
 *
 * Release 05 fix: session cookies were previously written into the incoming
 * request cookie jar, which never emits Set-Cookie headers to the browser.
 * They are now collected and attached to the outgoing redirect response
 * (official @supabase/ssr route-handler pattern), so the session genuinely
 * reaches the browser and survives refresh/direct navigation.
 */
function safeInternalPath(value: string | null): string | null {
  if (!value) return null;
  // Only same-origin absolute paths; reject protocol-relative "//host",
  // backslash tricks, control characters and oversized values.
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null;
  if (value.length > 200) return null;
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  return value;
}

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

  // Cookies set during the exchange must ride on the outgoing redirect, not
  // on the incoming request. Collected first, attached after the redirect
  // response is created.
  let cookiesToSet: { name: string; value: string; options: Record<string, unknown> }[] = [];
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookies) {
        cookiesToSet = cookies;
      },
    },
  });

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    // Failed authentication must never look signed in: no cookies attached.
    return NextResponse.redirect(origin + '/login?error=invalid_code');
  }

  const destination = safeInternalPath(next) ?? '/account';
  const response = NextResponse.redirect(origin + destination);
  for (const { name, value, options } of cookiesToSet) {
    response.cookies.set(name, value, options);
  }
  return response;
}
