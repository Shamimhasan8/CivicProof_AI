'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  Activity,
  Layers,
  LockKeyhole,
  Download,
  ArrowUpRight,
  AlertTriangle,
  Database,
  Eye,
  ListChecks,
  FileSearch,
  Clock,
  Server,
  FlaskConical,
  UserCheck,
  Play,
} from 'lucide-react';
import { registryStats } from '@/lib/civic/engine.mjs';
import { releaseLabel, sourceTreeUrl, REPOSITORY_URL, CANONICAL_URL, COMMIT_SHA } from '@/lib/civic/release.mjs';

type EvalCase = { id: string; group: string; expected: unknown; actual: unknown; source: string; passed: boolean };
type EvalReport = {
  runDate: string;
  total: number;
  passed: number;
  failed: number;
  metrics: Record<string, number>;
  timing: { suiteMilliseconds: number; note: string };
  unmeasured: string[];
  labelProvenance: string;
  gitCommit?: string;
  gitDirty?: boolean;
  cases: EvalCase[];
};
type GroupStat = { name: string; total: number; passed: number; failed: number };

function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: string }) {
  return <span className={'badge ' + tone}>{children}</span>;
}

function useEvaluationReport() {
  const [report, setReport] = useState<EvalReport | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch('/reports/evaluation.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data) setReport(data as EvalReport);
        else setMissing(true);
      })
      .catch(() => {
        if (!cancelled) setMissing(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return { report, missing };
}

function groupStats(cases: EvalCase[]): GroupStat[] {
  const order: string[] = [];
  const map = new Map<string, GroupStat>();
  for (const c of cases) {
    if (!map.has(c.group)) {
      map.set(c.group, { name: c.group, total: 0, passed: 0, failed: 0 });
      order.push(c.group);
    }
    const g = map.get(c.group)!;
    g.total += 1;
    if (c.passed) g.passed += 1;
    else g.failed += 1;
  }
  return order.map((name) => map.get(name)!);
}

/**
 * Homepage entry point for judges: one-click access to evaluation results,
 * the real architecture and the security boundaries.
 */
export function JudgeStrip({ onLaunchDemo }: { onLaunchDemo?: () => void }) {
  return (
    <section className="panel judge-strip">
      <div>
        <Badge tone="green">
          <ShieldCheck size={13} />
          JUDGE EVIDENCE PORTAL
        </Badge>
        <h3>Verify everything in one place</h3>
        <p>
          Machine-generated evaluation results, the actually deployed architecture, and an honest security
          boundary — each one click. Or start the guided demonstration for the full citizen workflow on
          synthetic documents.
        </p>
      </div>
      <div className="judge-links">
        <Link className="button secondary small" href="/evaluation">
          <Activity size={15} />
          Evaluation results
        </Link>
        <Link className="button secondary small" href="/architecture">
          <Layers size={15} />
          Architecture
        </Link>
        <Link className="button secondary small" href="/security">
          <LockKeyhole size={15} />
          Security &amp; responsible AI
        </Link>
        {onLaunchDemo && (
          <button className="button primary small" onClick={onLaunchDemo}>
            <Play size={15} />
            Launch guided demo
          </button>
        )}
      </div>
    </section>
  );
}

/** /evaluation — actual machine-generated benchmark results, failures first. */
export function EvaluationPortal() {
  const { report, missing } = useEvaluationReport();
  const stats = registryStats();
  const passRate = report ? Math.round((report.passed / Math.max(report.total, 1)) * 100) : null;
  const groups = report ? groupStats(report.cases) : [];
  const failed = report ? report.cases.filter((c) => !c.passed) : [];
  const percent = (v: number) => Math.round(v * 100) + '%';
  const metricLabels: Record<string, string> = {
    mismatchPrecision: 'Document mismatch precision',
    mismatchRecall: 'Document mismatch recall',
    comparisonAccuracy: 'Comparison accuracy (20 cases)',
    conditionalAccuracy: 'Conditional rule accuracy (15 cases)',
    abstentionRate: 'Unsupported-request abstention rate',
    fieldExtractionAccuracy: 'Structured text extraction (10 cases)',
    baselineExactStringAccuracy: 'Baseline: exact case-sensitive string match',
  };
  const reportCommit = report?.gitCommit || '';
  return (
    <>
      <div className="section-toolbar">
        <div className="inline-meta">
          <Badge tone={report && report.failed === 0 ? 'green' : report ? 'warning' : 'neutral'}>
            {report ? (report.failed === 0 ? 'All assertions passing' : report.failed + ' failing') : 'Report unavailable'}
          </Badge>
          <span>Generated by node tests/evaluate.mjs · read from /reports/evaluation.json</span>
        </div>
        <a className="button secondary small" href="/reports/evaluation.json" download>
          <Download size={15} />
          Download the report JSON
        </a>
      </div>

      {missing && (
        <div className="notice amber">
          <AlertTriangle size={18} />
          <span>
            No evaluation report could be loaded. Run <code>npm test</code> to regenerate
            public/reports/evaluation.json; this page only displays generated artifacts and never shows
            hardcoded numbers.
          </span>
        </div>
      )}

      {report && report.failed > 0 && (
        <div className="notice error">
          <AlertTriangle size={18} />
          <span>
            {report.failed} of {report.total} assertions failed on the last run:{' '}
            {failed.map((c) => c.id).join(', ')} — see the individual outcomes below. Failures are shown
            first and never hidden.
          </span>
        </div>
      )}

      {report && (
        <>
          <div className="evaluation-stats">
            <div>
              <strong>{report.total}</strong>
              <span>Total test cases</span>
            </div>
            <div>
              <strong>{report.passed}</strong>
              <span>Passed</span>
            </div>
            <div>
              <strong>{report.failed}</strong>
              <span>Failed</span>
            </div>
            <div>
              <strong>{passRate}%</strong>
              <span>Pass rate</span>
            </div>
          </div>

          <section className="panel doc-section">
            <div className="panel-title">
              <div>
                <span className="eyebrow">PROVENANCE</span>
                <h3>When, where and by whom</h3>
              </div>
              <Badge tone={report.failed === 0 ? 'green' : 'warning'}>
                <Clock size={12} /> {new Date(report.runDate).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })} · BD
              </Badge>
            </div>
            <ul>
              <li>
                Run timestamp: <code>{report.runDate}</code> · suite duration {report.timing.suiteMilliseconds} ms (
                {report.timing.note})
              </li>
              <li>
                Generated at commit:{' '}
                {reportCommit ? (
                  <a href={REPOSITORY_URL + '/tree/' + reportCommit} target="_blank" rel="noreferrer">
                    {reportCommit}
                    <ArrowUpRight size={11} />
                  </a>
                ) : (
                  'not recorded'
                )}
                {report.gitDirty ? ' (with uncommitted changes at run time)' : ''}
              </li>
              <li>
                This deployment: {releaseLabel()}
                {reportCommit && COMMIT_SHA && reportCommit !== COMMIT_SHA && (
                  <em>
                    {' '}
                    — the report was generated on a different commit than this deployment; rerun{' '}
                    <code>npm test</code> on the release commit to regenerate an exact match.
                  </em>
                )}
              </li>
              <li>Label provenance: {report.labelProvenance}</li>
            </ul>
          </section>

          <section className="panel doc-section">
            <div className="panel-title">
              <div>
                <span className="eyebrow">TESTED CATEGORIES</span>
                <h3>Results by category</h3>
              </div>
              <Badge tone="green">{groups.length} categories</Badge>
            </div>
            <div className="group-grid">
              {groups.map((g) => (
                <div key={g.name}>
                  <strong>
                    {g.passed}/{g.total}
                  </strong>
                  <small>
                    {g.name}
                    {g.failed > 0 && <em> · {g.failed} failed</em>}
                  </small>
                </div>
              ))}
            </div>
            <p>
              The {stats.rules} conditional source-linked draft mappings and the retrieval allowlist are covered
              by the conditional and abstention categories above. All mappings remain draft status pending
              specialist review; passing these tests does not establish legal correctness.
            </p>
          </section>

          <section className="panel doc-section">
            <div className="panel-title">
              <div>
                <span className="eyebrow">METRICS &amp; BASELINE</span>
                <h3>Measured accuracy against an exact-string baseline</h3>
              </div>
              <FlaskConical size={20} />
            </div>
            <table className="case-table">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {Object.keys(metricLabels)
                  .filter((k) => typeof report.metrics[k] === 'number')
                  .map((k) => (
                    <tr key={k}>
                      <td>{metricLabels[k]}</td>
                      <td>
                        <strong>{percent(report.metrics[k])}</strong>
                        {k === 'baselineExactStringAccuracy' && (
                          <em> — comparison baseline; the engine normalizes spacing, case and Bangla digits</em>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p>
              The baseline deliberately uses exact case-sensitive string comparison; the engine beats it by
              normalizing Unicode, spacing, case and Bangla numerals without ever treating a similar spelling
              as the same identity.
            </p>
          </section>

          <section className="panel doc-section">
            <div className="panel-title">
              <div>
                <span className="eyebrow">INDIVIDUAL OUTCOMES</span>
                <h3>Every case, pass or fail</h3>
              </div>
              <Badge>{report.cases.length} cases</Badge>
            </div>
            {groups.map((g) => (
              <details key={g.name} open={g.failed > 0}>
                <summary>
                  {g.name} — {g.passed}/{g.total}
                  {g.failed > 0 && <em> · {g.failed} FAILED</em>}
                  <ChevronHint />
                </summary>
                <table className="case-table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Expected</th>
                      <th>Actual</th>
                      <th>Evidence source</th>
                      <th>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.cases
                      .filter((c) => c.group === g.name)
                      .map((c) => (
                        <tr key={c.id}>
                          <td>
                            <code>{c.id}</code>
                          </td>
                          <td>{String(c.expected)}</td>
                          <td>{String(c.actual)}</td>
                          <td>
                            <small>{c.source}</small>
                          </td>
                          <td>
                            {c.passed ? (
                              <Badge tone="green">PASS</Badge>
                            ) : (
                              <Badge tone="warning">FAIL</Badge>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </details>
            ))}
          </section>

          <section className="panel doc-section">
            <div className="panel-title">
              <div>
                <span className="eyebrow">METHODOLOGY</span>
                <h3>How the benchmark works</h3>
              </div>
              <UserCheck size={20} />
            </div>
            <ol>
              <li>
                <strong>Document consistency (20 cases):</strong> formatting-only variations of one fictional
                identity must compare as consistent; genuine spelling or date differences must be flagged.
              </li>
              <li>
                <strong>Conditional requirements (15 cases):</strong> each boolean circumstance (lost, offline
                payment, adoption, technical profession, missing biometrics, marriage, divorce, under-6 age)
                must switch its rule&apos;s applicability exactly.
              </li>
              <li>
                <strong>Unknown / sensitive / negated requests (15 cases):</strong> demands outside the
                published collection must abstain with “Needs official clarification”, never approve.
              </li>
              <li>
                <strong>Noisy text extraction (10 cases):</strong> structured field parsing from messy
                synthetic text, including prompt-injection attempts that must be ignored as data.
              </li>
            </ol>
            <p>
              Safety regressions also assert: unconfirmed fields never produce comparisons; impossible dates are
              rejected; the synthetic marker is required; unsupported API actions are rejected; every rule cites
              a .gov.bd source; letters always state that nothing has been sent.
            </p>
          </section>

          <section className="panel doc-section">
            <div className="panel-title">
              <div>
                <span className="eyebrow">KNOWN LIMITATIONS</span>
                <h3>What these results do not mean</h3>
              </div>
              <AlertTriangle size={20} />
            </div>
            <ul>
              {report.unmeasured.map((u) => (
                <li key={u}>{u}</li>
              ))}
              <li>
                These are developer-authored synthetic benchmarks. They are not real-world passport verification
                accuracy, not independent legal review, and not raw-image OCR accuracy.
              </li>
              <li>
                The historical 60/60 report of 15 November 2026 predates this release; the numbers on this page
                come from the latest generated artifact only.
              </li>
            </ul>
          </section>
        </>
      )}
    </>
  );
}

function ChevronHint() {
  return <span className="chevron-hint">▾</span>;
}

/** /architecture — the deployed system, distinct from the proposed future RAG/LLM design. */
export function ArchitecturePortal() {
  const stats = registryStats();
  return (
    <>
      <div className="section-toolbar">
        <div className="inline-meta">
          <Badge tone="green">Current deployment · implemented &amp; smoke-tested</Badge>
          <span>{releaseLabel()}</span>
        </div>
        <a className="button secondary small" href="/reports/ARCHITECTURE.md" download>
          <Download size={15} />
          Architecture document
        </a>
      </div>

      <section className="panel doc-section">
        <div className="panel-title">
          <div>
            <span className="eyebrow">DEPLOYED SYSTEM</span>
            <h3>How a document becomes evidence — today</h3>
          </div>
          <Server size={20} />
        </div>
        <div className="diagram-scroll">
          <svg viewBox="0 0 940 390" role="img" aria-label="CivicProof AI data flow: a synthetic file is processed entirely in the citizen browser by Tesseract OCR or PDF.js, fields are confirmed by the human, a deterministic evidence engine compares them and applies conditional rules, findings link to official sources, and the timeline and clarification letter stay in the tab. The only server component is a stateless evidence API.">
            <title>CivicProof AI deployed data flow</title>
            <defs>
              <marker id="cp-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                <path d="M0,0 L7,3.5 L0,7 Z" fill="#5f794d" />
              </marker>
            </defs>
            <rect x="6" y="16" width="640" height="352" rx="14" fill="#f4f7ee" stroke="#5f794d" strokeDasharray="6 5" />
            <text x="22" y="40" fontSize="10" fontWeight="600" fill="#5f794d" letterSpacing="1">
              CITIZEN BROWSER — DOCUMENTS NEVER LEAVE THIS DEVICE
            </text>
            {[
              { x: 20, y: 66, w: 120, h: 54, t: 'Synthetic file', s: 'watermarked demo only' },
              { x: 168, y: 66, w: 156, h: 54, t: 'Local extraction', s: 'Tesseract.js · PDF.js' },
              { x: 352, y: 66, w: 134, h: 54, t: 'Editable fields', s: 'original values preserved' },
              { x: 512, y: 66, w: 120, h: 54, t: 'Human confirms', s: 'required gate' },
              { x: 20, y: 210, w: 330, h: 58, t: 'Deterministic evidence engine', s: 'name/DOB comparison · conditional rules · keyword retrieval' },
              { x: 386, y: 210, w: 146, h: 58, t: 'Source-linked finding', s: 'passage + rule + status' },
              { x: 556, y: 210, w: 76, h: 58, t: 'Timeline', s: 'citizen-reported' },
              { x: 386, y: 306, w: 246, h: 52, t: 'Editable clarification letter', s: 'deterministic bilingual template' },
            ].map((n) => (
              <g key={n.t}>
                <rect x={n.x} y={n.y} width={n.w} height={n.h} rx="9" fill="#ffffff" stroke="#c9d8b8" />
                <text x={n.x + n.w / 2} y={n.y + 24} fontSize="12" fontWeight="600" fill="#3c4f37" textAnchor="middle">
                  {n.t}
                </text>
                <text x={n.x + n.w / 2} y={n.y + 40} fontSize="9" fill="#7c8781" textAnchor="middle">
                  {n.s}
                </text>
              </g>
            ))}
            {[
              'M140,93 L166,93',
              'M324,93 L350,93',
              'M486,93 L510,93',
              'M572,120 L572,152 L185,152 L185,208',
              'M350,239 L384,239',
              'M532,239 L554,239',
              'M459,268 L459,304',
            ].map((d) => (
              <path key={d} d={d} fill="none" stroke="#5f794d" strokeWidth="1.6" markerEnd="url(#cp-arrow)" />
            ))}
            <path
              d="M350,222 C520,222 560,110 666,102"
              fill="none"
              stroke="#a96a26"
              strokeWidth="1.4"
              strokeDasharray="5 4"
              markerEnd="url(#cp-arrow)"
            />
            <text x="470" y="176" fontSize="9" fill="#a96a26">
              request text only — never file bytes
            </text>
            <rect x="670" y="66" width="256" height="66" rx="9" fill="#fdf8f1" stroke="#a96a26" strokeDasharray="4 4" />
            <text x="798" y="92" fontSize="12" fontWeight="600" fill="#8a5620" textAnchor="middle">
              Same-origin API /api/evidence
            </text>
            <text x="798" y="108" fontSize="9" fill="#a96a26" textAnchor="middle">
              stateless · no persistence · no request-body logging
            </text>
            <rect x="670" y="210" width="256" height="58" rx="9" fill="#ffffff" stroke="#c9d8b8" />
            <text x="798" y="234" fontSize="12" fontWeight="600" fill="#3c4f37" textAnchor="middle">
              Browser sessionStorage
            </text>
            <text x="798" y="250" fontSize="9" fill="#7c8781" textAnchor="middle">
              working case · this tab only · explicit deletion
            </text>
            <path d="M632,239 L668,239" fill="none" stroke="#5f794d" strokeWidth="1.6" markerEnd="url(#cp-arrow)" />
            <rect x="670" y="306" width="256" height="52" rx="9" fill="#f4f7ee" stroke="#c9d8b8" />
            <text x="798" y="328" fontSize="11" fontWeight="600" fill="#3c4f37" textAnchor="middle">
              Public CDN (OCR libraries)
            </text>
            <text x="798" y="344" fontSize="9" fill="#7c8781" textAnchor="middle">
              network required · pinned versions
            </text>
          </svg>
        </div>
        <p>
          The only server component is a stateless evidence API that receives the request text and selected
          circumstances, never file bytes or images. OCR and PDF parsing run inside the citizen&apos;s browser;
          the working case lives in sessionStorage for that tab alone and can be exported or explicitly deleted.
        </p>
      </section>

      <section className="panel doc-section">
        <div className="panel-title">
          <div>
            <span className="eyebrow">COMPONENT STATUS</span>
            <h3>What is implemented, tested, partial or planned</h3>
          </div>
          <ListChecks size={20} />
        </div>
        <table className="case-table">
          <thead>
            <tr>
              <th>Component</th>
              <th>Status</th>
              <th>Evidence / notes</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Citizen workspace (10 bilingual views + this portal)</td>
              <td>
                <Badge tone="green">Implemented</Badge>
              </td>
              <td>Production smoke test asserts every route and real 404s for unknown paths</td>
            </tr>
            <tr>
              <td>Browser-local OCR (Tesseract.js 5.1.1, eng+ben)</td>
              <td>
                <Badge tone="green">Implemented</Badge> · network-dependent
              </td>
              <td>Runs in the browser; raw-image OCR accuracy is not independently verified</td>
            </tr>
            <tr>
              <td>PDF text extraction (PDF.js 4.10.38)</td>
              <td>
                <Badge tone="green">Implemented</Badge>
              </td>
              <td>Text layer first, first-page OCR fallback, 5-page cap</td>
            </tr>
            <tr>
              <td>Deterministic comparison &amp; date validation</td>
              <td>
                <Badge tone="green">Implemented &amp; tested</Badge>
              </td>
              <td>20 benchmark cases; impossible/ambiguous dates rejected</td>
            </tr>
            <tr>
              <td>Conditional rule engine ({stats.rules} draft mappings)</td>
              <td>
                <Badge tone="green">Implemented &amp; tested</Badge> ·{' '}
                <Badge tone="warning">draft</Badge>
              </td>
              <td>15 applicability cases; every mapping awaits specialist legal review</td>
            </tr>
            <tr>
              <td>Keyword request retrieval with abstention</td>
              <td>
                <Badge tone="green">Implemented &amp; tested</Badge>
              </td>
              <td>15 unknown/sensitive/negated cases must abstain; API validation tests</td>
            </tr>
            <tr>
              <td>Source registry ({stats.registered} records)
            </td>
              <td>
                <Badge tone="green">Implemented</Badge> · partial evidence
              </td>
              <td>
                {stats.retrieved} retrieved, {stats.withEvidencePassages} with rule-linked passages,{' '}
                {stats.discoveryOnly} discovery-only, {stats.specialistReviewed} specialist-reviewed
              </td>
            </tr>
            <tr>
              <td>Evidence timeline, clarification letters, export/deletion</td>
              <td>
                <Badge tone="green">Implemented</Badge>
              </td>
              <td>sessionStorage lifecycle; deterministic bilingual templates</td>
            </tr>
            <tr>
              <td>Guided judge demonstration</td>
              <td>
                <Badge tone="green">Implemented</Badge>
              </td>
              <td>Complete synthetic scenario from the dashboard</td>
            </tr>
            <tr>
              <td>LLM, embeddings, semantic RAG</td>
              <td>
                <Badge>Planned — not deployed</Badge>
              </td>
              <td>No provider credentials configured; no model inference in this release</td>
            </tr>
            <tr>
              <td>Authenticated case storage, admin review workflows</td>
              <td>
                <Badge>Planned — not deployed</Badge>
              </td>
              <td>Proposed SQL schema included (migrations/) but not applied</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="panel doc-section">
        <div className="panel-title">
          <div>
            <span className="eyebrow">PROPOSED FUTURE DESIGN</span>
            <h3>Multilingual RAG &amp; LLM engine — planned, not deployed</h3>
          </div>
          <Badge tone="warning">Planned</Badge>
        </div>
        <div className="architecture">
          <div>
            <Database size={20} />
            <strong>Official corpus</strong>
            <small>curated gov sources</small>
          </div>
          <ArrowRightHint />
          <div>
            <Layers size={20} />
            <strong>Embeddings + pgvector</strong>
            <small>semantic retrieval</small>
          </div>
          <ArrowRightHint />
          <div>
            <FileSearch size={20} />
            <strong>Evidence-grounded LLM</strong>
            <small>cited answers only</small>
          </div>
          <ArrowRightHint />
          <div>
            <UserCheck size={20} />
            <strong>Uncertainty gate + human review</strong>
            <small>abstain on doubt</small>
          </div>
        </div>
        <p>
          Nothing in the row above is running today. The proposed pipeline would keep the same philosophy —
          retrieval before generation, citations mandatory, abstention on unsupported requests — and would add
          authenticated case storage (Supabase/PostgreSQL with row-level security and append-only audit logs)
          plus specialist rule review before any mapping is promoted from draft. Deploying any part of it
          requires a data-protection review, since today&apos;s privacy posture depends on nothing sensitive
          leaving the browser.
        </p>
        <p>
          The deterministic engine, comparison rules and letter templates already deployed would remain the
          fallback path if a model is unavailable, so reliability never depends on an external AI provider.
        </p>
      </section>
    </>
  );
}

function ArrowRightHint() {
  return <ArrowUpRight size={14} />;
}

/** /security — transparent control inventory and responsible-AI boundaries. */
export function SecurityPortal() {
  const controls: Array<[string, string]> = [
    [
      'Browser-local document processing',
      'OCR and PDF parsing run inside the citizen’s browser. File bytes and images are never uploaded to the server or any AI provider.',
    ],
    [
      'Upload validation',
      'MIME allowlist (PNG, JPEG, PDF, TXT), file-signature (magic-byte) checks, 8 MB file cap, 5 PDF-page cap, 40,000-character extraction cap, image dimension limits, and text-note limits (100 KB, 3,000 stored characters).',
    ],
    [
      'Synthetic-only scope',
      'The engine only accepts documents carrying a SYNTHETIC watermark marker. This is a demonstration guard, not a privacy control — content validation cannot guarantee detection of real PII.',
    ],
    [
      'Data minimization',
      'The working case lives in sessionStorage for one tab. Raw extraction text is not persisted to storage. Only the interface language uses localStorage. The request checker sends request text and selected circumstances to the same-origin API, which does not persist them.',
    ],
    [
      'Human confirmation gate',
      'Extracted fields never become confirmed without explicit review. No result authenticates citizenship or grants eligibility.',
    ],
    [
      'Stateless API with input bounds',
      'JSON body capped at 12,000 characters; queries capped at 2,000; strict action allowlisting; generic error messages; no request-body logging in application code.',
    ],
    [
      'Safe rendering',
      'React escapes all rendered text; document content is treated as data. Prompt-injection strings in documents are parsed as fields or ignored (regression-tested).',
    ],
    [
      'Fixed source allowlist',
      'Rule mappings cite Bangladesh .gov.bd hosts pinned in code; request text cannot add URLs or rules.',
    ],
    [
      'No credentials, no admin surface',
      'No API keys are committed or required. There is no public administrative route and no authentication facade; registry changes require reviewed code changes.',
    ],
  ];
  const limits: string[] = [
    'A SYNTHETIC marker is not a sensitive-data classifier: a real document could contain the word. This prototype must not be used for real citizen identity processing.',
    'There is no user authentication, no role-based access control and no production case database; administrative infrastructure is intentionally absent rather than hidden behind a fake login.',
    'No distributed rate limiter exists yet; endpoints are stateless and perform bounded work only.',
    'OCR libraries and language models download from public CDNs; subresource integrity and a strict CSP are future work.',
    'Browser storage is accessible to the browser itself (extensions, shared devices, physical access). Session restore can preserve sessionStorage; explicit deletion is provided.',
    'Hosting infrastructure may retain operational request metadata; no platform-level retention guarantee is claimed.',
    'No penetration test, independent security audit, Bangladesh privacy-law assessment, government approval, or compliance certification has been performed.',
  ];
  const boundaries: string[] = [
    'No passport approval, citizenship authentication, or legal-eligibility decision — ever.',
    'CivicProof AI never declares a government request unlawful; unsupported requests get “needs official clarification”, not a legal verdict.',
    'Missing evidence in a small, dated collection does not prove a request is invalid; every page says so.',
    'Citizen-reported timeline entries are labeled as unverified personal records, not government events.',
    'The clarification letter is an editable draft that the citizen reviews and sends personally; nothing is auto-submitted.',
  ];
  return (
    <>
      <div className="section-toolbar">
        <div className="inline-meta">
          <Badge tone="green">Transparent boundary inventory</Badge>
          <span>What is implemented today vs. what is honestly future work</span>
        </div>
        <a className="button secondary small" href="/reports/ARCHITECTURE.md" download>
          <Download size={15} />
          Architecture document
        </a>
      </div>
      <div className="notice">
        <ShieldCheck size={17} />
        <span>
          CivicProof AI is an independent GovTech prototype. It is not affiliated with, endorsed by, or
          connected to the Government of Bangladesh, and it never becomes a channel for real identity documents.
        </span>
      </div>
      <section className="panel doc-section">
        <div className="panel-title">
          <div>
            <span className="eyebrow">IMPLEMENTED CONTROLS</span>
            <h3>What actually protects this demo</h3>
          </div>
          <Eye size={20} />
        </div>
        <table className="case-table">
          <thead>
            <tr>
              <th>Control</th>
              <th>Implementation</th>
            </tr>
          </thead>
          <tbody>
            {controls.map(([name, detail]) => (
              <tr key={name}>
                <td>
                  <strong>{name}</strong>
                </td>
                <td>{detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="panel doc-section">
        <div className="panel-title">
          <div>
            <span className="eyebrow">KNOWN LIMITATIONS</span>
            <h3>What is not yet true</h3>
          </div>
          <AlertTriangle size={20} />
        </div>
        <ul>
          {limits.map((l) => (
            <li key={l.slice(0, 24)}>{l}</li>
          ))}
        </ul>
        <p>
          Future security work, in priority order: authenticated per-user case storage with row-level security,
          role-based reviewer workflows, append-only audit logs, abuse and rate controls, CSP and dependency
          integrity review, and an independent security assessment before any real-document capability is
          considered.
        </p>
      </section>
      <section className="panel doc-section">
        <div className="panel-title">
          <div>
            <span className="eyebrow">RESPONSIBLE AI BOUNDARIES</span>
            <h3>Humans decide. Evidence supports.</h3>
          </div>
          <UserCheck size={20} />
        </div>
        <ul>
          {boundaries.map((b) => (
            <li key={b.slice(0, 24)}>{b}</li>
          ))}
        </ul>
        <div className="button-row">
          <Link className="text-button" href="/evaluation">
            See the machine-generated evaluation results
            <ArrowUpRight size={14} />
          </Link>
          <Link className="text-button" href="/sources">
            Inspect the source registry
            <ArrowUpRight size={14} />
          </Link>
          <a className="text-button" href={REPOSITORY_URL} target="_blank" rel="noreferrer">
            Review the source code on GitHub
            <ArrowUpRight size={14} />
          </a>
        </div>
        <p className="microcopy">
          Canonical deployment: <a href={CANONICAL_URL}>{CANONICAL_URL}</a> · release {releaseLabel()} ·{' '}
          <a href={sourceTreeUrl()}>source tree</a>
        </p>
      </section>
    </>
  );
}
