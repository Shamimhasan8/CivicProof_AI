/**
 * Account page (Phase 5): verified server-side identity, trusted role from
 * role_assignments, and sign-out. Never trusts client state or user-editable
 * metadata. When Supabase is unconfigured, the page says so honestly.
 */
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';
import Link from 'next/link';
import SignOutButton from '@/components/civic/sign-out-button';

export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  const configured = supabaseConfigured();
  const user = await getAuthUser();

  if (!configured) {
    return (
      <main className="login-page">
        <div className="panel login-panel">
          <h1>Account</h1>
          <div className="notice">
            <strong>Not configured.</strong> This deployment has no Supabase credentials. There is no
            account system here — the public synthetic demonstration runs without persistence, and no
            mock account is shown.
          </div>
          <p className="microcopy">
            <Link href="/">← Back to the demonstration</Link>
          </p>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="login-page">
        <div className="panel login-panel">
          <h1>Account</h1>
          <p className="microcopy">You are not signed in.</p>
          <p>
            <Link className="button primary" href="/login">Sign in</Link>
          </p>
        </div>
      </main>
    );
  }

  const supabase = await getSupabaseServerClient();
  const { data: roles } = await supabase!
    .from('role_assignments')
    .select('role, assigned_at, revoked_at')
    .order('assigned_at');
  const activeRoles = (roles || []).filter((r: { revoked_at: string | null }) => !r.revoked_at);

  return (
    <main className="login-page">
      <div className="panel login-panel">
        <h1>Account</h1>
        <p className="microcopy">
          Signed in as <strong>{user.email}</strong>
        </p>
        <p className="microcopy">
          Trusted roles (provisioned by the team, never self-assigned):{' '}
          <strong>{activeRoles.map((r: { role: string }) => r.role).join(', ') || 'citizen (default)'}</strong>
        </p>
        <SignOutButton />
        <p className="microcopy">
          <Link href="/admin">Admin workspace</Link> · <Link href="/review">Reviewer workspace</Link> · <Link href="/">Public demonstration</Link>
        </p>
      </div>
    </main>
  );
}
