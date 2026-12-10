import Link from 'next/link';

/**
 * Branded 404 for any path the citizen workspace does not render.
 * Server-rendered with the shared design system; no case state is involved.
 */
export default function NotFound() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '24px',
        background: 'var(--paper)',
      }}
    >
      <div
        className="panel"
        style={{
          maxWidth: '520px',
          width: '100%',
          padding: '30px 30px 26px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          alignItems: 'flex-start',
        }}
      >
        <span className="badge">404 · Not found</span>
        <h1 style={{ fontSize: '22px', letterSpacing: '-0.5px', lineHeight: 1.3 }}>
          This page does not exist.
        </h1>
        <p style={{ margin: 0 }}>
          The address you opened is not part of the CivicProof AI workspace. The demonstration
          routes are available from the navigation after you return to the overview.
        </p>
        <Link className="button primary" href="/">
          Return to the workspace
        </Link>
        <p style={{ margin: 0, fontSize: '11px' }}>
          Independent GovTech prototype. Not affiliated with or endorsed by the Government of
          Bangladesh.
        </p>
      </div>
    </main>
  );
}
