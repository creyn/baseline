# Proposal

## Why

The review screen works against a mock (the archived change [add-review-screen](../archive/2026-12-08-add-review-screen/proposal.md)). Nothing yet lets a person sign in, send a lab result and see it come back as approved results. This change is the first path through the whole system: **sign in, import a file, review it, see the approved results.** The owner decided on 2026-12-07 to build it next, with the sign-in through Entra External ID from the start ([ADR-0010](../../../docs/adr/0010-identity-users-and-consent.md)) and with the server's second check of masked pages ([ADR-0003](../../../docs/adr/0003-masking-in-the-browser-and-a-second-check.md)).

Every part of it is decided in an ADR. This change says what is built now, in what order, and what waits.

## What Changes

- **API in .NET** (`services/api`): serves the UI, runs the sign-in as a backend for frontend, keeps the session in a cookie, owns SQL. Security headers, antiforgery, input and daily limits ([ADR-0013](../../../docs/adr/0013-application-security-baseline.md)).
- **SQL**: the tables of [docs/data-model.md](../../../docs/data-model.md), plus `User`, `Consent` and the daily counters; Row-Level Security on every table; migrations as an EF Core bundle.
- **Sign-in and consent** (U1, without withdrawal): Entra External ID, accounts by invitation, the consent text in Polish with its version.
- **Import** (U2): masking in the browser (the spike's rules, in TypeScript, in a Web Worker), the review of the masked pages, the upload of one ZIP, the version rules of [ADR-0006](../../../docs/adr/0006-document-lifecycle-and-review.md) and [ADR-0016](../../../docs/adr/0016-retry-replaces-a-failed-version.md), a list of documents with their status.
- **Checker** (`services/checker`, Python): the shape check and the OCR check of every page before any AI service.
- **Status consumer** in the API: `Blocked`, `Extracted` and `Failed`; `Extracted` writes the results as `PendingReview`.
- **Review on the real API** (U3): the two calls of [review-contract](../../specs/review-contract/spec.md), implemented in .NET; the UI drops the mock in production.
- **Approved results**: one list of the user's approved results, newest first.
- **Sweeper** in the API: versions stuck in `Uploaded` are sent again or end in `Failed (timeout)` ([ADR-0005](../../../docs/adr/0005-asynchronous-import-pipeline.md), point 7).
- **Deployment**: SQL, Key Vault, the API, the checker and the migration job in Bicep, deployed and smoke tested like the extractor.

## Capabilities

### New Capabilities

- `identity`: sign-in, the session, consent, the user id, isolation between users.
- `import`: masking in the browser, the upload, versions and their status, the list of documents.
- `checker`: the second check of masked pages.
- `results-list`: the user's approved results.

### Modified Capabilities

- `extraction-contracts`: the messages `CheckRequested` and `Blocked`; the manifest gets the kept regions and the hash of the original.
- `deployment`: the new resources, identities, alerts and smoke test.
- `review-contract`: the contract file holds the new calls too, names the cookie and the antiforgery header (task 7.3 of the archived change), and returns dates read from a document with their printed offset. The review calls themselves are implemented as they are.
- `review-screen`: the UI gets the antiforgery token from `GET /api/me`, and the date is shown as printed, as on the results list.

## Scope

In scope: everything above, for the owner as the only user (see the design, owner decisions 1 and 2).

Out of scope, each a later change:

- Withdrawing consent and deleting the account (U10), deleting a document (U8), the export (U11).
- Drawing mask boxes, on the masked pages before sending and on a blocked document (U4). A blocked document shows its regions; the user imports again after changing the file.
- Reprocessing from the checked ZIP (U9). "Retry" after any failure works by importing the same file again, which makes a new version ([ADR-0016](../../../docs/adr/0016-retry-replaces-a-failed-version.md)).
- The page image and highlighting on review; the way back from review to the document page (task 8.1 of the archived change).
- Trends and charts (U5 beyond one list), the agent (U6), summaries (U7), the parameter dictionary (`mappings`).
- Several photos as one document. One PDF or one photo is one document.

## Impact

- No ADR is superseded. Where an ADR leaves a choice open, the [design](design.md) makes it. The owner accepted two temporary deviations: no deletion yet (G5, ADR-0010 point 9) and no drawing of mask boxes (ADR-0003 point 2). The hash lookup of ADR-0006 (point 3) keeps its rule but becomes a `POST` with the hash in the body. The design's owner decisions name all three.
- Gates: G1 through the browser masking, plain PNG pages and the checker; G2 by the region of every new resource; G3 through filters, RLS and a test; G4 because only approval sets `Approved` and the list reads only `Approved`; G6 through managed identities and a certificate in Key Vault. G5: the deletion this change does (failed versions and their blobs, ADR-0016) reaches SQL and every container; deleting a document or an account does not exist yet, which is why the owner is the only user.
- New CI jobs for .NET (build, tests, migrations on an empty SQL Server container) and for the checker.
