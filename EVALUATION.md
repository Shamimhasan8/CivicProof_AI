# Evaluation

Run `npm test` or `node tests/evaluate.mjs`. The script writes real results to public/reports/evaluation.json and fixtures to tests/fixtures/benchmark.json. The live docs read those results. The build regenerates the report from the exact deploying tree, so a failing case blocks deployment.

## 60 developer-authored synthetic cases (historical regression, unchanged)
- 20 name/date comparison cases: formatting equivalence versus real spelling/date differences.
- 15 conditional requirement cases: seven binary conditions and one under-six case.
- 15 unknown, sensitive, negated or extra-document requests, expected to abstain.
- 10 noisy **text** extraction cases. These do not measure raw-image OCR.

## 187 additional Priority 2 cases
- **Registry invariants (8):** unique IDs, valid references, SHA-256 content hashes recomputed, allowlisted official hosts, no blocked/discovery-only source supplying evidence, explicit review states, dynamic counts, archived snapshots for directly retrieved sources.
- **Three-valued logic (41):** strict age parsing (whitespace, decimals, negatives, out-of-range, non-numeric all UNKNOWN — never zero or a default), unknown conditions never silently false, string values never coerced to booleans, boolean-only possession, guided vs ordinary context separation, conservative field comparison.
- **Language intelligence (28+):** script/language detection (bn/en/banglish/mixed), Unicode normalization, Bengali numeral folding, negation preservation, clitic-tolerant alias matching (সংশোধন → সংশোধনও), controlled expansion without replacement, false-match guards, versioned dictionary.
- **Retrieval (13):** the measured ladder below, determinism, scope filters, validation safety, and the documented miss.
- **Semantic (14):** provider manifest completeness, honest fallback labeling, dimension-mixing refusal, L2 normalization, pinned metrics.
- **Hybrid + compound (34):** RRF math verification, reranking, MMR diversity, pipeline transparency, redaction before retrieval, compound decomposition across scripts, engine authority.
- **AI assistant (25):** offline labeling, uncertainty and evidence gates, claim/citation validation with labeled test doubles, malformed-output retry, provider-prompt privacy capture, rate limits and daily budget, plus a live smoke case that exercises the real provider when one initializes in the running environment (verified live on glm-4-plus in the sandbox build; skipped-and-labeled offline where none exists). Canned outputs are test doubles, never presented as runtime AI.
- **Letters (11):** every quoted passage verbatim from the registry, provenance URLs, unsent-draft markers, non-allegation language.

## Measured retrieval ladder

Labeled fixtures: 20 development queries (tuning only) + 20 held-out test queries, spanning Bengali, English, Banglish, and mixed text. BM25 parameters and the alias dictionary were tuned on the dev split only. Metrics: hit@5 and MRR over gold evidence chunks/rule mappings.

| System | Dev hit@5 / MRR | Test hit@5 / MRR |
| --- | --- | --- |
| V1 keyword (baseline) | 19/20 · 0.808 | 17/20 · 0.775 |
| V2 BM25 + multilingual normalization | 20/20 · 0.963 | 19/20 · 0.950 |
| V2.5 semantic (labeled local fallback, 1024-dim, 0.1 floor) | 20/20 · 0.900 | 19/20 · 0.950 |
| V3 hybrid RRF + rerank (deployed) | 20/20 · 0.963 | 19/20 · 0.950 |
| V3 + MMR (λ=0.7) | — | 19/20 · 0.950 |

Honest notes: one documented miss persists at every level (Bengali morphological variant "নাম ঠিক করার নিয়ম") because fixing it after seeing the test split would violate split discipline. An earlier 20/20 hybrid result relied on sub-floor noise matches and was corrected when the semantic noise floor was introduced to stop gibberish queries returning "evidence". The dev sweep over k1/b was flat, so the standard defaults (k1=1.2, b=0.75) were retained rather than fitting an arbitrary winner. A grievance-channel query with no rule mapping is retrievable only by the corpus-based systems, not by rule-only V1.

## Not measured
Real-document OCR accuracy, multilingual OCR fairness, generation quality beyond citation validity (faithfulness and helpfulness need human review), neural multilingual embeddings (no provider available; the labeled fallback is measured instead), unseen semantic query relevance, model token use, provider cost, production latency, citizen outcomes or legal correctness. Browser smoke tests are separately recorded in docs/QA.md.
