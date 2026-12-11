# Authorization matrix

Two independent enforcement layers: PostgreSQL RLS (the real boundary — verified with 28/28 real-database tests, see `public/reports/supabase-rls.json`) and the application mirror (`lib/supabase/authorization.mjs` + route guards + server components, 18/18 suite cases). Neither trusts client state, URL parameters, hidden UI, or user-editable metadata.

| Capability | Anonymous | Citizen (owner) | Reviewer (assigned) | Admin |
| --- | --- | --- | --- | --- |
| Public evidence + fictional demo + aggregate evaluation | ✔ | ✔ | ✔ | ✔ |
| Submit own redacted synthetic case (with explicit consent) | ✘ (401) | ✔ | ✔ | ✔ |
| Read own case status/reference | ✘ | ✔ (own only) | — | ✔ |
| Read another citizen's case | ✘ | ✘ | ✘ | ✔ |
| Read internal review opinions (before case REVIEWED) | ✘ | ✘ | ✔ (assigned) | ✔ |
| Read own case's permitted final outcome | ✘ | ✔ (REVIEWED/CLOSED) | — | ✔ |
| Append opinion on assigned case | ✘ | ✘ | ✔ (own assignment, started) | ✘ |
| Overwrite/delete an opinion | ✘ | ✘ | ✘ (append-only) | ✘ |
| Assign reviewers | ✘ | ✘ | ✘ | ✔ (audit-evented) |
| Read full audit history | ✘ | ✘ | ✘ | ✔ only |
| Update/delete audit events | ✘ | ✘ | ✘ | ✘ (no policy exists for anyone) |
| Change own role | ✘ | ✘ | ✘ | ✘ (privileged provisioning only) |
| Direct DB access bypassing RLS | ✘ | ✘ | ✘ | ✘ (service-role key is server-isolated) |

## Verified denial evidence (real PostgreSQL, `npm run test:rls`)

Cross-citizen read denied; citizen→audit denied; self-role-insert/update denied; anon read+insert denied; filing a case for another user denied; duplicate idempotency rejected; owner status flip without the transition function denied (no UPDATE policy); unassigned reviewer read denied; opinion before review-start denied; opinion update/delete denied (0 rows); audit update/delete denied even for admin; revoked reviewer loses access immediately; profiles self-only; non-synthetic case rejected by CHECK; invalid state transition rejected; failed submissions roll back completely (transactional).

## Honest limits

The hosted application is NOT deployed (no Supabase credentials) — these are real local-database results, not hosted-production evidence. Direct-SQL superuser access can always bypass RLS by design; the service-role key must stay server-side and isolated to justified privileged operations. UUID unpredictability is never used as an authorization control.
