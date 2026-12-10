# CivicProof AI — Foundation Audit (Priority 1 execution, 10 December 2026)

This audit was produced from a fresh clone of `Shamimhasan8/CivicProof_AI`
(`main` @ `fbbeb77`, "Add files via upload", tree hash verified below). It
records the actual state of the repository before any Priority‑1 change.
Findings use severity levels **Critical / High / Medium / Low / Info**. Each
finding lists affected files, supporting evidence, and the resolution applied
by this execution phase. Resolutions are described as *planned* until the
corresponding commit has passed `npm test`, `npm run typecheck`,
`npm run lint`, `npm run build` and `npm run test:production`.

Audit environment: Node v24.23.0 (local verification; the repository pins
Node 22.x for Vercel — `.npmrc` sets no `engine-strict`, so local Node 24
does not block `npm ci`), npm 11.21.3, git 2.47.3, Linux x64.

## Repository snapshot

| Property | Value |
| --- | --- |
| Default branch | `main` (8 commits, all "Add files via upload" / "Initial commit") |
| HEAD at audit | `fbbeb77` |
| Framework | Next.js 16.3.4 (App Router), React 19.2.6, TypeScript 5.9.3, Tailwind 4 via `app/globals.css` |
| Secondary build target | Vinext / Cloudflare Worker ("Sites" scripts `dev:sites`, `build:sites`, `start:sites`) — original ChatGPT Sites path |
| App architecture | Single client SPA (`components/civic/app.tsx`) rendered by `app/page.tsx`; internal "views" switched by `usePathname()` |
| Test suite | `tests/evaluate.mjs` (60 synthetic benchmark cases + safety assertions, writes `public/reports/evaluation.json`) and `tests/api.mjs` (API validation) |
| Committed evaluation report | 60/60 pass, run date `2026-11-15T05:38:27.565Z` (predates current HEAD; treated as stale until rerun) |

## Findings

### F-01 · Critical — All citizen sub-routes 404 on direct URL, refresh, and external links

- **Files:** `app/` (only `app/page.tsx` + `app/api/evidence/route.ts` exist); `components/civic/app.tsx` (expects `/dashboard`, `/document-check`, `/requirements`, `/requirement-checker`, `/journey`, `/clarification`, `/sources`, `/docs`, `/settings`, `/services`).
- **Evidence:** `find app -name 'page.tsx'` returns only `app/page.tsx`. The SPA performs client-side view switching via `usePathname()`, but Next.js only serves `/`. Any direct navigation to the ten sub-views returns the framework 404 page. `APPLY_VERCEL_FIX.md` itself warns: "If using GitHub's editor, preserve the exact route filename `app/[...slug]/page.tsx`" — the file was never uploaded with the GitHub web uploads (the `[…slug]` directory name is not uploadable through that path).
- **Contradicting claim:** `DEPLOYMENT.md` states "The catch-all app page restores the dashboard and all citizen routes omitted from the GitHub upload" and "all 11 primary HTML routes plus the real API handler passed locally on 15 November 2026". The claim is unverifiable from the repository because the file that would enable those routes is absent.
- **Resolution:** restore a maintained catch-all route with an explicit route whitelist; unknown paths must call `notFound()` and return a real 404 (the naive patch variant served the SPA for *every* slug, which returns HTTP 200 for nonexistent pages — explicitly prohibited). Add a branded `app/not-found.tsx`. Extend `scripts/verify-production.mjs` to assert both the valid routes and the 404 behaviour.

### F-02 · Critical — `npm run test:production` fails: the script it invokes does not exist

- **Files:** `package.json` (`"test:production": "node scripts/verify-production.mjs"`), missing `scripts/verify-production.mjs`.
- **Evidence:** `ls scripts/verify-production.mjs` → not found; the npm script exits with `MODULE_NOT_FOUND`. `README.md` and `APPLY_VERCEL_FIX.md` both document this command as a working gate.
- **Resolution:** restore the smoke test from the reviewed patch, hardened: dynamic port selection, production server readiness wait, per-route 200 + content assertions, request-checker API behaviour check, an explicit 404 assertion for a nonexistent route, and a nonzero exit code on any failure.

### F-03 · High — Dead download link on the technical documentation page

- **Files:** `components/civic/app.tsx` (`/docs` view: "Submission package" → `/reports/CivicProof_Submission_Package.zip`); `public/reports/` (file absent); `scripts/package-submission.py` (generator present).
- **Evidence:** the ZIP is not in the repository, so the documented download 404s. `README.md` claims "The downloadable submission ZIP includes the source and these documents."
- **Resolution:** regenerate the archive with the existing generator (which already excludes `.env*`, keys and build output), verify its contents, commit it, and confirm the link resolves in the production smoke test.

### F-04 · High — No single source of truth; documentation points at the non-canonical deployment and denies GitHub publication

- **Files:** `SUBMISSION.md` (Site link is the ChatGPT Sites URL; "GitHub: not published"), `README.md` ("GitHub publication requires a target repository"), `/docs` roadmap table ("GitHub publication — Not connected to a target repository"), `TASKS.md` ("Publish to a supplied GitHub repository" unchecked).
- **Evidence:** the repository exists at `https://github.com/Shamimhasan8/CivicProof_AI`; the intended canonical production deployment is `https://civic-ten-nu.vercel.app/`. Historical screenshots reportedly show divergent counts between deployments (4 vs 6 sources, 16 vs 17 rules); the registry in this repository contains 5 sources (SRC‑01…SRC‑05, one discovery-only) and 16 rules (R01…R16). The alternative deployment's source code is not available through authorized access, so no merge from it is claimed — the GitHub repository is authoritative.
- **Resolution:** declare GitHub the single source of truth and the Vercel URL the canonical deployment in every document; add non-sensitive release metadata (app version + Git commit) so every deployment is traceable to a repository version; keep the alternative deployment untouched but explicitly non-canonical.

### F-05 · High — No judge-facing evaluation / architecture / security routes; counts hardcoded

- **Files:** `components/civic/app.tsx` (dashboard foot "16 draft rule mappings" as a literal; `/docs` is the only technical page).
- **Evidence:** `/evaluation` (machine-generated results), `/architecture` and `/security` do not exist. `public/reports/evaluation.json` exists and is fetched by `/docs`, but there is no dedicated results page, no failure-first presentation, and no freshness warning. The dashboard and docs hardcode the rule count ("16") even though the registry is the source of truth.
- **Resolution:** add a Judge Evidence Portal entry point on the homepage and navigation; add `/evaluation` (reads the generated JSON artifact, shows totals, pass rate, metrics, per-case outcomes, limitations, run timestamp and repository version; prominent failure display and stale-report warning), `/architecture` (responsive diagram of the actually deployed system, clearly separated from the proposed future RAG/LLM architecture) and `/security` (transparent control inventory: implemented vs future work). Compute all source/rule counts dynamically from the registry.

### F-06 · Medium — Dashboard first-open shows empty states with no one-click demonstration

- **Files:** `components/civic/app.tsx` (dashboard stats render `00` documents, `0/4` checklist, `00` events until the user loads data).
- **Evidence:** legitimate empty states, but a judge's first click shows a bare workspace. The existing "Try a guided example" only preloads two documents and navigates to `/document-check`; it does not walk through conditional requirements, evidence inspection, unsupported-request handling, or the clarification letter.
- **Resolution:** add a bilingual "Launch Guided Demo" action that loads a complete fictional scenario (synthetic NID "Amina Rahman", synthetic passport "Amina Rahaman", DOB 1998-04-12, a conditional-requirement context, a sample additional-document request, source-linked findings and a clarification-letter opportunity) and guides through seven labelled steps without marking unconfirmed fields as confirmed and without fabricating statistics. Preloaded typed samples are labelled distinctly from live OCR output; a live OCR run on the watermarked sample images remains available with an honest fallback when CDN dependencies are unavailable. An existing active session is not silently overwritten.

### F-07 · Medium — Source registry metadata gaps and ambiguous wording

- **Files:** `lib/civic/engine.mjs` (source records), `components/civic/app.tsx` (`/sources` view).
- **Evidence:** records lack an explicit jurisdiction and last-update field; "Not established" is shown for unknown publication dates (ambiguous — the source is published, the date is unknown; required wording is "Publication date not verified"); the UI does not separate registered vs retrieved vs passage-bearing vs discovery-only vs specialist-reviewed counts. SRC‑05 (myGov) is a discovery-only link whose fetch timed out and must never be counted as usable passport evidence (the dashboard stat already excludes it — keep that).
- **Resolution:** extend the registry schema with jurisdiction, lastUpdate, evidence fields; compute all counts dynamically; display "Publication date not verified"; keep SRC‑05 discovery-only and excluded from evidence counts; keep all rule mappings at draft/pending-review status.

### F-08 · Medium — Raw OCR/extraction text persisted to browser sessionStorage

- **Files:** `components/civic/app.tsx` (full state, including `rawTexts`, is written to `sessionStorage` under `civicproof-v1`).
- **Evidence:** `useEffect` serializes the entire state; extracted document text is not necessary after field extraction. Phase‑7 data-minimization requirement: avoid storing unnecessary raw OCR text in browser storage.
- **Resolution:** persist only the minimized case state (fields, context, documents, events, request, letter, sourceIds); keep `rawTexts` in memory only and label the "Extracted text" panel accordingly after a restore.

### F-09 · Medium — "SYNTHETIC" marker is the only content gate for uploads

- **Files:** `lib/civic/engine.mjs` (`extractFields` throws unless the text matches `/synthetic/i`), `SECURITY.md` (already admits a marker is not a sensitive-data classifier).
- **Evidence:** a real identity document containing or modified to contain the word would pass the gate. The prototype scope remains synthetic-only, so the correct engineering response is to strengthen everything around the gate without pretending it is a PII classifier.
- **Resolution:** keep the synthetic-only scope; add image dimension limits (reject degenerate and oversized images before OCR), keep existing MIME/signature/size/page-count/text-length bounds; relabel controls so the marker is described as a demo guard, never as privacy protection; document that content validation cannot guarantee detection of real PII.

### F-10 · Low — No branded 404 page

- **Files:** `app/` (no `not-found.tsx`).
- **Evidence:** unknown routes currently fall through to the default framework 404 with no way back into the application.
- **Resolution:** add `app/not-found.tsx` linking back to the dashboard; assert 404 status in the smoke test.

### F-11 · Low — Local "delete" wording could be mistaken for administrative record deletion

- **Files:** `components/civic/app.tsx` (Settings: "Delete all case records"; timeline per-event delete).
- **Evidence:** all deletion is browser-tab-local, but the wording ("Delete all case records") could be read as deleting administrative case records. No public admin route and no fake authentication exist (verified) — administrative infrastructure is correctly absent.
- **Resolution:** rename the control to unambiguously describe clearing this tab's temporary session data; keep the confirmation step; state that administrative/audit records do not exist in this prototype and local clearing cannot delete them.

### F-12 · Info — Sites/connector scaffolding retained deliberately

- **Files:** `app/chatgpt-auth.ts`, `lib/connectors.ts`, `lib/connector-contract.mts`, `scripts/connector-preview/`, `scripts/sites-env.*`, `worker/`, `vite.config.ts`, `db/`, `drizzle/`, `migrations/`.
- **Evidence:** unused by the Vercel build but required by the preserved `*:sites` scripts and excluded from the standard type check (`tsconfig.json` excludes `vite.config.ts`, `scripts/vite`, `worker`). No fabricated Sites project ID is introduced. Decision: keep as-is; do not delete history or scaffolding.

### F-13 · Info — Node engine pin vs local verification runtime

- **Files:** `package.json` / `package-lock.json` (`"engines": {"node": "22.x"}`).
- **Evidence:** Vercel builds on Node 22.x per `DEPLOYMENT.md`; local verification for this audit ran on Node 24.23.0 because Node 22 is not installed in this environment. `.npmrc` does not set `engine-strict`, so installs are not blocked. This is an environment difference, not an application defect; production smoke-test results below were produced on Node 24 and the Vercel build remains pinned to 22.x.

### F-14 · Medium — Committed evaluation report predates the audited tree

- **Files:** `public/reports/evaluation.json` (runDate `2026-11-15`), `tests/fixtures/benchmark.json`.
- **Evidence:** HEAD `fbbeb77` post-dates the committed report; historical 60/60 results must not be presented as current until rerun.
- **Resolution:** rerun `npm test` on the final tree, commit the regenerated artifact, and have `/evaluation` show the real run timestamp with a stale-report warning (report older than the current release) instead of trusting any hardcoded number.

## What is already correct and preserved

- The deterministic engine (`lib/civic/engine.mjs`) is a clean, testable module: conservative normalization (NFKC, Bangla digits, zero-width), strict ISO-date validation, abstention-first request checking, bilingual letter templates, and a registry that separates retrieval date, version and review status. Sixteen draft rules cite five sources; every rule's source URL is pinned to a `.gov.bd` host and asserted in tests.
- The API route (`app/api/evidence/route.ts`) is stateless with body-size caps, action allowlisting and generic errors.
- The test suite is genuine and self-writing: 60 cases across four groups with honest metrics, an exact-string baseline comparison, unmeasured-capability disclosure and label-provenance statements.
- Security/privacy documentation (`SECURITY.md`, `RESPONSIBLE_AI.md`, `DATA_PROVENANCE.md`) is candid about limits and does not overclaim.
- No credentials, `.env` files or tokens are committed; `.gitignore` covers `.env*`, keys and build output.

## Execution order (this phase)

1. F‑01/F‑02/F‑10 — routing repair + production smoke test (build gate green first).
2. F‑03 — regenerate the submission archive.
3. F‑04 — canonical URL + release metadata everywhere.
4. F‑05 — Judge Evidence Portal (`/evaluation`, `/architecture`, `/security`) and dynamic counts.
5. F‑06 — guided demonstration.
6. F‑07/F‑08/F‑09/F‑11 — registry integrity, storage minimization, upload hardening, deletion wording.
7. F‑14 — rerun tests, regenerate artifacts, update every stale document claim, final verification.

## Resolution status (10 December 2026)

| Finding | Status | Fixing commit |
| --- | --- | --- |
| F‑01 missing catch-all / 404 sub-routes | Resolved — whitelist catch-all, unknown paths return genuine 404 | `d84104b` |
| F‑02 missing production smoke test | Resolved — 20-check smoke test (14 routes, 404, assets, API) | `d84104b` |
| F‑03 dead submission-package link | Resolved — archive regenerated and committed | `d84104b` |
| F‑04 stale canonical claims / no release metadata | Resolved — GitHub source of truth, canonical Vercel URL, version + deploying commit published in every footer | `fe989f0` |
| F‑05 no judge routes / hardcoded counts | Resolved — `/evaluation`, `/architecture`, `/security`, homepage portal strip, all counts computed via `registryStats()` | `0647628` |
| F‑06 empty first-open dashboard | Resolved — bilingual 7-step guided demo with synthetic scenario, overwrite confirmation, labeled typed-sample vs live-OCR | `9f9da38` |
| F‑07 registry metadata gaps / "Not established" | Resolved — jurisdiction + lastUpdate fields, "Publication date not verified", 5-category registry summary, generated `source-registry.json` with integrity assertions | `a4178a4` |
| F‑08 raw OCR text in sessionStorage | Resolved — minimized persistence and exports | `a4178a4` |
| F‑09 marker as only content gate | Strengthened — image dimension bounds added; marker documented as a demo guard, not a PII classifier; scope remains synthetic-only | `a4178a4` |
| F‑10 no branded 404 | Resolved | `d84104b` |
| F‑11 deletion wording ambiguity | Resolved — "Clear this tab's session data" with explicit no-administrative-records statement | `a4178a4` |
| F‑12 Sites scaffolding | Kept deliberately (documented decision) | — |
| F‑13 Node engine pin vs local Node 24 | Documented; Vercel stays on 22.x, local verification on 24 with no engine-strict | — |
| F‑14 stale evaluation report | Resolved — suite rerun on the final tree; the build command now regenerates the report at deploy time from the exact deploying commit, and failing tests block deployment | `a4f3c82` |

Final-tree verification (all passing): `npm ci`, `npm test` (60/60 + registry integrity + API validation), `npm run typecheck`, `npm run lint` (0 problems), `npm run build` (test gate + compile), `npm run test:production` (14 routes, 404 handling, 5 static assets, evidence API). The canonical deployment `https://civic-ten-nu.vercel.app/` served release `v2.0.0` with the Judge Evidence Portal and genuine 404 behaviour verified remotely after push.
