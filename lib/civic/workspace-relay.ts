/**
 * In-memory workspace relay (final acceptance pass).
 *
 * WHY THIS EXISTS: the citizen workspace is a single client-side app
 * (components/civic/app.tsx) that renders one view per pathname. The Next.js
 * App Router discards the page component on every pathname change — the old
 * instance's pending state updates die with the unmounted tree, which wiped
 * the guided-demo scenario, extracted fields, timeline and drafts on EVERY
 * navigation. The team's "interactive elements do not work" complaint traced
 * to exactly this: the guided demo navigated and rendered an empty page.
 *
 * THE FIX: relayed state lives in this MODULE-level store and every setter
 * writes through SYNCHRONOUSLY at call time (never deferred to a React
 * render, because the last render of the unmounting instance may never
 * happen). The next mount restores the snapshot, so the workspace behaves
 * like one continuous application across route transitions.
 *
 * PRIVACY: the relay lives ONLY in JavaScript memory. Nothing is written to
 * sessionStorage, localStorage or any server — a page reload, a new tab or a
 * closed tab starts completely fresh, exactly as before. The sessionStorage
 * allowlist (context flags + document booleans only) is unchanged.
 */

export type WorkspaceSnapshot = {
  v: 1;
  /** Full working case: rawTexts, context, documents, fields, events, request, letter, sourceIds. */
  state: unknown;
  textOrigin: { nid: string; passport: string };
  docMeta: unknown;
  demandResult: unknown;
  assistantQ: string;
  assistantResult: unknown;
  demoStep: number;
  letterName: string;
  letterRef: string;
  letterLang: 'en' | 'bn';
  toast: string;
};

type RelayKey = keyof WorkspaceSnapshot;

let snapshot: WorkspaceSnapshot | null = null;

/** Take the saved snapshot (read once at component mount), null when absent. */
export function takeWorkspaceSnapshot(): WorkspaceSnapshot | null {
  return snapshot;
}

/**
 * Synchronously patch one field of the relay — called at SETTER time (not
 * render time) so a route transition can never lose the most recent write.
 */
export function patchWorkspaceSnapshot(key: RelayKey, value: unknown) {
  snapshot = { ...(snapshot ?? ({ v: 1 } as WorkspaceSnapshot)), [key]: value } as WorkspaceSnapshot;
}

/** Save a whole snapshot at once (explicit transitions, e.g. demo launch). */
export function saveWorkspaceSnapshot(s: WorkspaceSnapshot) {
  snapshot = s && s.v === 1 ? s : null;
}

/** Drop the snapshot entirely (explicit session clearing). */
export function clearWorkspaceSnapshot() {
  snapshot = null;
}
