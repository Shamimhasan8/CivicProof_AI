'use client';

import React, { useState } from 'react';

/** Admin case actions: assign a provisioned reviewer, close, archive. */
export default function AdminActions({ caseId, reviewers }: { caseId: string; reviewers: { user_id: string; email: string | null }[] }) {
  const [reviewer, setReviewer] = useState('');
  const [priority, setPriority] = useState('normal');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function call(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, case_id: caseId, ...extra }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'The action failed.');
      setMessage('Done. The case view reflects the change.');
      setTimeout(() => window.location.reload(), 600);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'The action failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="form-content">
      <h4>Workflow actions</h4>
      <label>
        Assign reviewer
        <select value={reviewer} onChange={(e) => setReviewer(e.target.value)}>
          <option value="">— choose a provisioned reviewer —</option>
          {reviewers.map((r) => (
            <option key={r.user_id} value={r.user_id}>
              {r.email || r.user_id.slice(0, 8)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Priority
        <select value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="low">low</option>
          <option value="normal">normal</option>
          <option value="high">high</option>
        </select>
      </label>
      <div className="button-row">
        <button className="button primary" disabled={!reviewer || busy} onClick={() => call('assign', { reviewer_id: reviewer, priority })}>
          Assign reviewer
        </button>
        <button className="button secondary" disabled={busy} onClick={() => call('close')}>
          Close case
        </button>
        <button className="button secondary" disabled={busy} onClick={() => call('archive')}>
          Archive case
        </button>
      </div>
      {message && <p className="microcopy">{message}</p>}
    </div>
  );
}
