# Tasks

One pull request per group, in this order. Each starts with its reviewer run and ends with green CI.

## 1. Spec (this pull request)

- [x] 1.1 Proposal, design and the specs `identity`, `import`, `checker`, `results-list`, and the changes to `extraction-contracts`, `deployment`, `review-contract` and `review-screen`

## 2. Contracts

- [x] 2.1 `messages.v1`: `CheckRequested` and `Blocked` with `regions` (`page`, `x`, `y`, `w`, `h`, `rule`); examples
- [x] 2.2 `manifest.v1`: `keptRegions` (one list per page, `kind`, fractions) and `originalSha256`; a check that the lists match `order`; examples
- [x] 2.3 `api.v1.openapi.json`: `GET /me`, `POST /consent`, `GET /documents`, `POST /documents`, `POST /documents/lookup`, `GET /results` (with `collectedHasTime`), `GET /health` (under `servers` `/api`), with their problem types (`/problems/invalid-lookup`, 403, 409, 413, 422, 429, 503 with `Retry-After`) and examples; the UI's zod schemas parse them

## 3. API skeleton

- [x] 3.1 `services/api` solution, `GET /api/health`, problem details, the security headers, `index.html` for the UI's routes; `Directory.Build.props` with `RestorePackagesWithLockFile` and the committed `packages.lock.json`; unit tests in `*.Tests`, container tests in `*.IntegrationTests` (AGENTS.md, ".NET on the small machine"); the peak memory of the first local build reported; check that the real `dotnet test` accepts the flags of `tools/dotnet-local.sh`
- [x] 3.2 One image with the UI build; CI job for build and tests (actions pinned), restoring in locked mode; a CI check that every `*.csproj` has its own `packages.lock.json`
- [x] 3.3 OpenTelemetry to Application Insights with `userId`, `docId`, `verId` and the trace context; query strings and the `Cookie` and `Set-Cookie` headers dropped from request telemetry and error reports, with a test; no exception message in a span or a log record (type and stack stay; known gap: the removal matches strings, so code never puts an exception message into a log value or template argument)
- [x] 3.4 A test that every mapped route is in the contract

## 4. SQL

- [x] 4.1 EF Core model of `docs/data-model.md` plus `User`, `Consent`, `DailyUsage`; the first migration
- [x] 4.2 Row-Level Security: predicate functions (by `UserId`; `User` by `Id` or `ExternalId`; the `sweeper` role), filter and block predicates, the connection interceptor
- [x] 4.3 The `sweeper` role, its stored procedures, and the database users created from client ids
- [x] 4.4 CI: migrations on an empty SQL Server container; the isolation test (G3) and the sweeper role test
- [x] 4.5 `docs/data-model.md`: the new tables

## 5. Infrastructure

- [x] 5.1 Bicep: SQL server (Entra admin: the job's identity; firewall: Azure services) and database, Key Vault, the `keys` container, the API app with its two identities, the migration job, roles (a custom delete-only role on `clean`), locks; the API app sets `APPLICATIONINSIGHTS_CONNECTION_STRING` and `AZURE_CLIENT_ID` (its own identity), because the API refuses to start outside Development without them (task 3.3)
- [x] 5.2 Deploy workflow: build the API image and the bundle; deploy the Bicep with the API's current image; run the job; then update the API's image; smoke test `GET /api/health`
- [ ] 5.3 Alerts: dead letters on every queue, the SQL allowance, the log alert on `AccountDeleted`, `ConsentDeclined`, `CertificateExpiring`, `VersionFailed`
- [ ] 5.4 `infra/README.md`: the owner's steps for the External ID tenant, the app registration, the certificate and the invitations

## 6. Sign-in and consent

- [ ] 6.1 OpenID Connect with the certificate from Key Vault; `/signin` with a safe return path, `/signout`; sign-in runs before `TelemetryIdsMiddleware` (task 3.3), and a test checks `userId` on the request span and the log entry; sign-in is the API's first SQL connection, so the API wires `AddBaselineDatabase` here, checks `IS_MEMBER('sweeper') = 0` on its own connection at startup and refuses to start otherwise (`api` and `sweeper` never share a user)
- [ ] 6.2 The session cookie, Data Protection keys in `keys` wrapped by Key Vault
- [ ] 6.3 `GET /api/me`, `POST /api/consent` (idempotent, also at once), the cookie issued again with `userId`; 401 and 403 rules; `Consent:CurrentVersion` and its test against the locale file
- [ ] 6.4 Antiforgery on every state-changing call and `POST /signout` (task 7.3 of the archived add-review-screen)
- [ ] 6.5 UI: the consent screen (Polish text and version in the locale files; no promise of deletion that does not exist), the 401 redirect to `/signin`, the token from `GET /api/me` instead of the dev placeholder, read again after consent; a 403 `/problems/consent-required` on any call leads to the consent screen (`web/src/api/client.ts`)
- [ ] 6.6 U1 diagram script: the cookie name, `/api` prefix, the token in `GET /api/me`, the cookie with the `oid` before consent and `userId` after

## 7. Upload

- [ ] 7.1 `POST /api/documents`: 413, validation before decoding (stored entries, plain PNG, hashes, manifest), the version rules with 200, 202 and 409, `incoming`, `CheckRequested` after the commit, deletion of failed versions' blobs
- [ ] 7.2 The daily limit in the version transaction (UTC day, conditional update); 429
- [ ] 7.3 `GET /api/documents` and `POST /api/documents/lookup` (the hash in the body; 200 with the list's item or `document: null`; 422 for a malformed hash)
- [ ] 7.4 Tests: retry of a lost response, two first imports at once, two uploads at once, a retry after `Failed`, the limit with parallel uploads, every refused input

## 8. Masking in the browser

- [ ] 8.1 `web/src/masking`: the spike's rules in TypeScript, tested on OCR fixtures; two gaps of ADR-0003 fixed with tests (nearest row, words on a mask box)
- [ ] 8.2 The Web Worker with PDF.js and Tesseract.js, served from our domain: Tesseract.js loads its core, WASM and Polish data from our domain, PDF.js runs with `isEvalSupported` false, and no `data:` fonts; the CSP of ADR-0013 stays as it is; photos scaled to at most 25 megapixels
- [ ] 8.3 The ZIP (stored entries) and its manifest; a PNG encoder in the worker: 8-bit RGB, only `IHDR`, `IDAT`, `IEND`; page hashes after approval

## 9. Import UI

- [ ] 9.1 Pick a file, the hash lookup, masking with progress
- [ ] 9.2 The masked pages: send or give up
- [ ] 9.3 The documents page with status, polling, the regions of a blocked version, the link to review
- [ ] 9.4 Diagram scripts: U2 (`POST /api/documents/lookup` instead of the `GET` with the hash, one `POST /api/documents`, polling `GET /api/documents`), U4 (the same call instead of `POST /documents/{docId}/versions`) and U9 (the lookup)

## 10. Checker

- [ ] 10.1 `services/checker`: the receiver, the header checks, the shape check, the OCR check by region kind, `clean` or `Blocked`, resume, retries and `Failed`
- [ ] 10.2 The rules tested on the fixtures of 8.1; a test that both sides give the same verdict; shape-check images drawn in the tests
- [ ] 10.3 Bicep: the checker app, its identity and roles; CI job; the smoke test's checker step (a blank page through `incoming` to `clean`)

## 11. Status consumer

- [ ] 11.1 The hosted service on `status`: `Blocked`, `Failed` (with `VersionFailed`), `Extracted` with the `text` blob, the document dates and one transaction; Bicep: the `status` queue scale rule of `ca-baseline-api` (task 5.1 left it out, because without this consumer it would keep the API awake on the smoke test's `Extracted` events)
- [ ] 11.2 Tests: duplicates, a missing blob, an unknown major version, a deleted version, a database that resumes within the delivery

## 12. Review on the API

- [ ] 12.1 `GET …/review` and `POST …/approve` as in `review-contract`, with the computed flag
- [ ] 12.2 `docs/data-model.md` (task 7.2 of the archived add-review-screen): the state of each unread place, the origin of an entered result, the page of a result
- [ ] 12.3 U3 diagram script (task 7.1 of the archived add-review-screen, issue #57)
- [ ] 12.4 The UI uses the API in production; the mock stays for tests and `npm run dev`; the "to check" about the printed offset in `web/src/form/collectedAt.ts` is dropped

## 13. Approved results

- [ ] 13.1 `GET /api/results` with the G4 filter; tests with `PendingReview`, `Approved` and `Archived` versions
- [ ] 13.2 The results page in the UI, the date as printed as on the review screen, with a test in another time zone

## 14. Sweeper

- [ ] 14.1 Once at start and every 5 minutes while awake; resend up to 3 times, then `Failed (timeout)`; the daily `CertificateExpiring` check; Bicep: the daily cron scale rule of `ca-baseline-api` (task 5.1 left it out until the sweeper exists)
- [ ] 14.2 Tests with the sweeper's role only

## 15. After merge

- [ ] 15.1 The owner imports one real result end to end; the results in the runbook, not in the repository
- [ ] 15.2 Archive the change
