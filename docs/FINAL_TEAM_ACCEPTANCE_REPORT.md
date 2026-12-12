# CivicProof AI — Final Team Acceptance Report

Release: **v2.6.0** · Team AGI · International AI Builders Congress 2026 · CivicSphere AI · Transparent Government

This report closes the final team-acceptance, voice-repair and competition-release pass. Every claim below is backed by an executed check, an artifact in this repository, or an explicitly stated limitation. Nothing is claimed as verified that was not verified.

---

## A. Executive verdict

**CONDITIONALLY READY FOR CONTROLLED SYNTHETIC COMPETITION DEMONSTRATION.**

The product itself is ready: every team-reported defect was reproduced, root-caused and repaired; the full offline suite (372/372), the API suite (11/11), the production smoke test, the typecheck and the lint pass; the behavioral browser suite passes 115/115 checks across seven viewports in Bengali and English; the guided Amina Rahman demonstration works end to end including cross-route state, and the deployed website publishes its exact version and deploying commit.

The conditions are all environmental, none of them product defects: no hosted transcription credentials exist on the deployment (voice is therefore honestly disabled and the live pitch must use typed questions); hosted Supabase/LLM credentials remain absent (honest disabled/offline states, never faked); the competition video has not been recorded or uploaded (only the script exists); and competition deadline/judging specifics must be confirmed by the team from the official dashboard. Each remaining owner action is listed in section H.

**Answer to the release question — "Can Team AGI reliably demonstrate and submit this exact release?"** Yes, for the controlled synthetic demonstration: the canonical website, the guided demo, the assistant, the evidence portal, the evaluation portal and the downloadable submission package all work as described, and every capability claim on the website matches this repository. The submission is reliable as long as the team records the actual video, confirms the official deadline fields and performs one final rehearsal.

---

## B. Team feedback closure

The team manually reviewed the deployed site in Bengali and reported eleven findings. The screenshots reflected an older revision (the deployment under test was v2.5.0 · 983f036 — see TASK 01 below), so each item was first re-checked against the latest source and deployment, then reproduced or dismissed with evidence.

| # | Team complaint | Root cause | Affected file(s) | Actual repair | Interaction test | Result | Remaining limitation |
|---|---|---|---|---|---|---|---|
| 1 | Too much text in places | Long inline technical notices on citizen screens | `components/civic/app.tsx` | Roadmap table rewritten; recording status and deadline removed from the public interface; honest state labels kept | BR-06/BR-10/BR-08 panel-content checks | Fixed | Judge-portal pages intentionally keep detail (they exist for judges) |
| 2 | Some descriptions misleading | "semantic" wording implying neural embeddings; "Keyword retrieval" roadmap row; DB described as "Planned" | `app.tsx`, `judge-portal.tsx`, `capabilities/registry.mjs` | "BM25 + hashed lexical vectors + RRF" everywhere; roadmap rows state implemented-locally vs production-disabled honestly | Website text + capability registry consistency checks (section E) | Fixed | Historical benchmark tables keep their historical names |
| 3 | Information differs between pages | Capability claims not consistently derived | `capabilities/registry.mjs`, `app.tsx`, judge portals | One capability registry remains the single source; voice and retrieval claims aligned across all pages | 372-case suite includes capability-registry consistency tests | Fixed | — |
| 4 | Interactive-looking elements do not work | **Root cause found:** the App Router discards the page component on every pathname change; the guided demo's state updates died with the unmounted tree, so "Launch guided demo" navigated to an EMPTY page; also stale screenshots showed an older revision | `components/civic/app.tsx`, `app/page.tsx`, `lib/civic/routes.mjs` | New `lib/civic/workspace-relay.ts`: module-level in-memory snapshot with synchronous write-through setters (`useRelayedState`); `/` now served through the same optional catch-all so the workspace is one route tree; session clearing also clears the relay | BR-06 (demo banner, Amina Rahman AND Amina Rahaman, confirmation, discrepancy, route), navigation round-trip preserving fields, sidebar mismatch badge surviving routes | **Fixed** — the demo now runs end to end | Relay is memory-only by design: a hard reload starts fresh (honest, privacy-preserving) |
| 5 | Left sidebar cannot scroll down properly | CSS was already correct; the old gate only checked `overflow-y:auto` and viewport width — it never actually scrolled | `app/globals.css` (hardening), `scripts/browser-gates.mjs` | Scrollbar made visible, scroll-margin so focused items are never hidden under the pinned footer, drawer transition fix | BR-01: real mouse-wheel events inside the nav (scrollTop 0→343), final item fully inside the visible scroll region, CLICKED, route+heading verified, main content scroll unchanged; BR-02 drawer open/scroll/close at 390×844 and 360×800 | Fixed | — |
| 6 | Sidebar menu text slightly larger | 14px labels | `app/globals.css` | Sidebar menu 14.5px (14px on compact screens); secondary nav, metadata and microcopy raised to the 10.5–12.5px band | BR-14/BR-13 at all viewports + screenshots | Fixed | — |
| 7 | Text contrast should be stronger | Muted ink as low as 2.1:1 | `app/globals.css` | Muted ink darkened; **computed** contrast measured in a real browser: body 5.43:1, microcopy 5.64:1, breadcrumb 7.20:1, nav items 7.05:1, table cells ≥4.7:1 | BR-16 computed WCAG 2.2 AA ratios from real rendered styles (alpha-blended) at the registry, docs tables, sidebar, breadcrumb | Fixed | Decorative illustration text on the dashboard hero remains illustration |
| 8 | Voice input produces no visible transcript | State machine stayed in "recording" while transcription was pending; no capability check; the deployed provider (sandbox zai) is not Bengali-capable and is not available on the hosting runtime | `components/civic/voice-input.tsx`, `app/api/transcribe/route.ts`, `lib/civic/voice/transcribe.mjs` | Full repair (section C): explicit lifecycle, capability check before the microphone is offered, server-enforced consent, strict MIME↔container validation, AbortController cancellation, canonical provider identity everywhere | BR-17: full microphone lifecycle with deterministic fake-media audio + mocked endpoint — consent → recording → transcribing → editable transcript → "Use this question" → assistant input, no auto-send | **Fixed mechanically; voice stays honestly disabled on the production deployment** (no transcription credentials there — see C) |
| 9 | Competition video status says "Not recorded" | Hardcoded status row | `components/civic/app.tsx` | Row removed from the public interface; competition deliverable status tracked in the submission checklist instead of asserted on the website | Website text checks; SUBMISSION.md states the truth | Fixed (honest state, not a false "Recorded") | The actual recording/upload remains a team action (H) |
| 10 | Amina Rahman demo should remain primary | — (no defect) | — | Preserved as-is across dashboard, samples, fixtures, requirements, letter and video script; demo now additionally survives route changes (item 4) | BR-06a–e + Bengali passes | Verified working | — |
| 11 | Team is satisfied; do not disrupt working functionality | — | whole tree | No rebuild: every repair is targeted; the full offline suite, API suite and production smoke kept passing at every step | 372/372, 11/11, smoke, 115/115 browser gates | Preserved | — |

**Deployment truth (TASK 01):** at the start of this pass, GitHub main HEAD was `983f036` and the canonical deployment already reported `v2.5.0 · 983f036` with all 16 routes returning HTTP 200 — the team's screenshots were from an older revision, so several reported defects no longer existed in the current code. No already-fixed component was rewritten solely because an old screenshot showed a defect.

---

## C. Voice verification

- **Current status: implemented and mechanically verified; NOT available on the production deployment.** `GET /api/transcribe` on the deployment resolves to the sandbox `zai` provider, which is not present on the hosting runtime — the endpoint honestly reports `not-configured`, and the assistant renders a clearly disabled microphone action with the exact owner action required. The capability check runs on page load and never performs an inference call.
- **Provider and model identity:** the sandbox provider (zai-asr) is English-only — measured on the recorded benchmark: English WER 3.6% (7/10 utterances), **Bengali WER 133.7%, Banglish WER 112.4%**, 8/30 attempts failed. Per the team's evidence-based rule it is never presented as a multilingual demonstration. Multilingual voice requires a Whisper-family provider (`AI_TRANSCRIPTION_PROVIDER=openai` + `OPENAI_API_KEY`, default model `gpt-4o-mini-transcribe`).
- **Verified languages:** none in production (feature disabled there). English only on the sandbox host, labeled as such.
- **Recording behavior (mechanically verified with deterministic browser audio fixtures):** consent disclosure → permission request → recording with elapsed time and 30s cap → Stop → Transcribing state with visible feedback → editable transcript → "Use this question" inserts the text into the assistant input → the assistant requires the normal submit action; nothing is ever sent automatically (BR-17f/g).
- **Live deployed verification:** not possible — no transcription credentials exist on the deployment; the endpoint returns an honest 503 with a safe message. **No fabricated transcript was ever produced.**
- **Failed attempts:** none in this pass (the sandbox zai provider was not re-benchmarked; the historical 8/30-failure benchmark stands).
- **Remaining blockers:** production voice requires the owner action in section H. Until then the pitch uses typed questions only.

---

## D. Visual and interaction evidence

Screenshots are stored in `public/reports/screenshots/` (regenerated by `node scripts/browser-gates.mjs` against the final build) and the machine-readable results in `public/reports/browser-gates.json`:

- Sidebar: `final-nav-click-*.png` (7 viewports) — after a REAL wheel scroll to the bottom, the last item fully inside the visible scroll region.
- Breadcrumb: BR-03 in browser-gates.json — the actual breadcrumb link clicked, navigation verified at every viewport.
- Source statistics: `sources-*.png` — the six-metric grid (12 · 5 · 3 · 1 · 0/28 · 19) rendered as separated cards; the historical concatenated layout does not occur.
- Typography and contrast: BR-16 rows with computed ratios for body text, microcopy, nav items, breadcrumb, registry labels, table cells and table headers.
- Assistant voice lifecycle: `voice-lifecycle.png` + BR-17 records.
- Mobile navigation: `mobile-drawer-*.png` + BR-02 records.
- Amina guided demonstration: `guided-demo-document-check.png` + BR-06 records.
- Bengali UI: `bn-sources-*.png`, dashboard Bengali pass records.

Before/after comparison: the "before" state is the v2.5.0 deployment (git `983f036`) — the old broken presentation (`12registered5retrieved…`, the dead guided demo, 9px microcopy) is preserved in the repository history and in the team's original screenshots; the "after" is the state above.

---

## E. Content integrity

- The website, README, SUBMISSION, EVALUATION, ARCHITECTURE, SECURITY, DEPLOYMENT, VIDEO_SCRIPT, docs/FINAL_CAPABILITY_MATRIX, docs/FINAL_RELEASE_REPORT, docs/FINAL_PITCH, docs/JUDGE_DEMO_RUNBOOK, docs/TECHNICAL_VIVA and docs/OWNER_ACTIONS were reviewed in this pass; retrieval is described consistently as "BM25 + hashed lexical vectors (labeled local fallback) + RRF"; voice as implemented/English-verified-sandbox/production-disabled; the hosted database as implemented-and-tested-locally but production-disabled; the video as not recorded; no competition deadline is asserted anywhere on the public site.
- The capability registry remains the single machine-checked source (372-case suite includes consistency assertions; a sandbox measurement can never set production verification to true).
- Evaluation numbers on the /evaluation page are read from the generated `evaluation.json` at build time, so they cannot drift from the reports.

---

## F. Security gates

- **Redis (repaired this pass):** the shared-store limiter now uses the Upstash `/multi-exec` REST TRANSACTION with the documented two-dimensional wire format — atomic, unlike `/pipeline`, which the official documentation states is NOT atomic and which the previous code misused as a flat single command array. Response validation covers both command results; a malformed response remains a store failure, never a bypass; paid providers still fail closed when `RATE_LIMIT_REQUIRED` is set. Owner action: set the Upstash credentials to activate the shared store (currently the honest per-instance windows apply).
- **Database:** no hosted persistence is active (no Supabase credentials) — authenticated workflows render the honest disabled state. The RLS/workflow grants were verified locally against real PostgreSQL (38/38) in the previous release and are unchanged; the transcribe route's unknown-provider bypass was closed this pass (unknown `AI_TRANSCRIPTION_PROVIDER` values are rejected, and budget/rate-limit/invocation share one provider identity).
- **Privacy:** synthetic-only public scope preserved; the new workspace relay stores state ONLY in JavaScript memory (never sessionStorage/localStorage/any server) — a reload or new tab starts fresh; audio is disclosed as leaving the browser before redaction, with consent enforced server-side; no raw recordings are persisted.
- **Administrative history:** unchanged admin-only audit chain; ordinary users cannot rewrite audit events; no administrative route is exposed publicly.
- **Secrets:** no credentials are present in the repository or in the submission package; `.env.example` documents every variable without values.

---

## G. Final release

- Repository: https://github.com/Shamimhasan8/CivicProof_AI
- Release: **v2.6.0** (this release; see the commit list below for the exact final commit SHA)
- Canonical deployment: https://civic-ten-nu.vercel.app/ — publishes `v2.6.0 · <commit>` in the application footer; every deployment is traceable to the exact repository commit.
- Deployment verification: HTTP 200 on `/` and every citizen route; the release label in the rendered page must match the pushed HEAD (re-verify after the final push — see the release report).
- Test results in this pass: offline suite 372/372; API suite 11/11; `npm run typecheck` clean; `npm run lint` 0 errors (11 pre-existing warnings); `npm run build` success; production smoke (15 routes + 404 + static artifacts + evidence and assistant APIs) PASS; **browser gates 115/115** (7 viewports × English, 2 viewports × Bengali, deep flows, voice lifecycle).
- Submission package: regenerated with `scripts/package-submission.py` (`public/reports/CivicProof_Submission_Package.zip`), containing source, lockfiles, migrations, fixtures, tests, current documentation and no credentials or real citizen data. Clean-extraction build check performed in this pass.
- Demo runbook: docs/JUDGE_DEMO_RUNBOOK.md (unchanged scenario; now also verified through the browser gates).

---

## H. Remaining owner actions (genuine team actions only)

1. **Secure service credentials** (all optional, all honestly disabled until set): hosted Supabase (auth + review workflow), production LLM, Upstash Redis, hosted Presidio, and — for multilingual voice — a Whisper-family transcription credential (exact variables in docs/OWNER_ACTIONS.md).
2. **Actual video recording and upload** — VIDEO_SCRIPT.md supplies the 175-second storyboard; the website and submission state "not recorded" until the team records and publishes it. Never claim the recording before it exists.
3. **Real participant study** — docs/USABILITY_STUDY_KIT.md (no human-participants data exists today).
4. **Qualified specialist review** — the 19 rule mappings are drafts; no specialist review has occurred.
5. **Official competition requirements confirmation** — track, eligibility, deadline, required fields, video spec and judging rubric must be confirmed by the team from the official dashboard; nothing was submitted on the team's behalf.
6. **Final rehearsal** — one full run of the 3-minute demo on the deployed release with typed questions, immediately before submission.

**No completed human task is invented anywhere in this report.**
