'use client';

/**
 * Login (Phase 5): email one-time-code sign-in for authorized accounts.
 * Registration into privileged roles is impossible from here — roles come
 * only from provisioned role_assignments (service-side). When Supabase is
 * not configured, the page explains the honest disabled state: no fake
 * login, no mock dashboard.
 */
import React, { useState } from 'react';
import Link from 'next/link';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase/client';

export default function LoginPage() {
  const configured = isSupabaseConfigured();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  async function requestCode(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { error: err } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false }, // no unrestricted self-registration
    });
    if (err) {
      setError(
        err.message === 'Email not found'
          ? 'This email is not an authorized account. Ask the team to provision one.'
          : 'Sign-in could not start. Please try again.'
      );
      return;
    }
    setSent(true);
  }

  return (
    <main className="login-page">
      <div className="panel login-panel">
        <h1>CivicProof — sign in</h1>
        <p className="microcopy">
          সাইন ইন · Authorized demonstration accounts only. Reviewer and administrator accounts are
          provisioned individually by the team; self-registration into privileged roles is not possible.
        </p>
        {!configured ? (
          <div className="notice">
            <strong>Not configured.</strong> This deployment has no Supabase credentials, so
            authenticated review workflows are disabled. The public synthetic demonstration continues
            without any database. This is stated honestly — there is no demo login and no mock
            dashboard here.
          </div>
        ) : sent ? (
          <div className="notice">
            Check <strong>{email}</strong> for a one-time sign-in code. The code expires shortly and
            can only be used once.
          </div>
        ) : (
          <form onSubmit={requestCode} className="form-content">
            <label>
              Authorized email
              <input
                type="email"
                required
                maxLength={120}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.org"
              />
            </label>
            <button className="button primary" type="submit" disabled={!email.includes('@')}>
              Send one-time code
            </button>
          </form>
        )}
        {error && <p className="error-text">{error}</p>}
        <p className="microcopy">
          <Link href="/">← Back to the public demonstration</Link>
        </p>
      </div>
    </main>
  );
}
