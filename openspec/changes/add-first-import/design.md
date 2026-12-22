# Design

## Context

The decisions are in the ADRs: hosting ([ADR-0004](../../../docs/adr/0004-serverless-hosting-and-operations.md)), languages ([ADR-0002](../../../docs/adr/0002-languages-dotnet-python-and-typescript.md)), masking and the check ([ADR-0003](../../../docs/adr/0003-masking-in-the-browser-and-a-second-check.md)), the pipeline ([ADR-0005](../../../docs/adr/0005-asynchronous-import-pipeline.md)), versions and review ([ADR-0006](../../../docs/adr/0006-document-lifecycle-and-review.md), [ADR-0016](../../../docs/adr/0016-retry-replaces-a-failed-version.md), [ADR-0018](../../../docs/adr/0018-unread-results-and-low-confidence-words.md)), sign-in ([ADR-0010](../../../docs/adr/0010-identity-users-and-consent.md), [ADR-0015](../../../docs/adr/0015-internal-user-id-and-log-identifiers.md)), security ([ADR-0013](../../../docs/adr/0013-application-security-baseline.md)) and deployment ([ADR-0019](../../../docs/adr/0019-deployment-with-bicep-and-a-smoke-test.md)). This design makes the choices they leave open, and only those.

## Goals and non-goals

Goal: the owner signs in, imports a real lab result, reviews it and sees the approved results, with every gate that applies met, and the exceptions the owner accepted named (decisions 1 and 2).

Non-goals: the use cases listed as out of scope in the [proposal](proposal.md).

## Decisions

### The API

- **One project**, `services/api/Baseline.Api` (.NET 10, ASP.NET Core minimal APIs), with `services/api/Baseline.Api.Tests` (xUnit). One container image: a Node stage builds `web/`, the .NET stage publishes the API and copies the build to `wwwroot`. Every path without a file extension that is not under `/api`, `/signin`, `/signout` or `/signin-oidc` serves `index.html` (with `Cache-Control: no-cache`), so the UI's routes work on reload; a missing file such as an old asset is a 404, never `index.html`.
- **Calls are under `/api`**, as in the contract. Errors are RFC 9457 problem details, with the strict problem types of the contract. A body over the upload limit is 413 from Kestrel, before the API reads it.
- **The contract grows**: `contracts/api.v1.openapi.json` gets the calls of this change (`GET /api/me`, `POST /api/consent`, `GET` and `POST /api/documents`, `POST /api/documents/lookup`, `GET /api/results`, `GET /api/health`; in the file without the `/api` prefix, which is its `servers`), with their problem types: 403 consent needed, 409 a version in progress, 413, 422 with the rule, 429, and 503 with `Retry-After` while the database wakes. The API has a test that every route it maps is in the contract, and the UI's zod schemas parse every example, as for the review.
- **No fingerprint in a URL.** `originalSha256` is a fingerprint of a document ([ADR-0015](../../../docs/adr/0015-internal-user-id-and-log-identifiers.md), point 4), so it travels only in request bodies: the lookup is `POST /api/documents/lookup` (decision 6). Request telemetry still drops query strings, in case a later call puts something there.
- **No `Cookie` header in telemetry.** Request telemetry, logs and error reports never record the `Cookie` or `Set-Cookie` header, and a test checks it (decision 5).
- **No exception message in telemetry.** An exception message can quote its input (`int.Parse` does), and the input can be a lab value. Spans keep the error status, the exception type and no message, stack or status description. A log record keeps the stack trace, and its exception is replaced by one that has no message; the messages of the whole chain (inner and aggregated exceptions) are taken out of the entry's text and string attributes, and an exception given as a value becomes its type name. Application Insights groups these exceptions under one type (`ExceptionWithoutMessage`); the real type is the first line of the message and the attribute `exception.original_type`. **Rule for code: never put an exception message into a log value or a template argument.** The removal matches strings, so a message that is cut, changed or formatted before it is logged is not found. That is a known gap; the rule closes it. Messages shorter than 4 characters are removed only where they are the whole value.

### SQL

- **EF Core 10** with the SQL Server provider. Migrations are code; the Deploy workflow builds an EF Core migration bundle and runs it in a Container Apps job ([ADR-0004](../../../docs/adr/0004-serverless-hosting-and-operations.md), point 4). Every migration stays compatible with the previous release.
- **Who may do what in SQL:**
  - The migration job's identity is the SQL server's Entra admin. The migration job runs the EF Core bundle, then creates the other database users from their identities' client ids (`DatabaseUsers.CreateSql`: `CREATE USER … WITH SID = …, TYPE = E`; the SID of a managed identity is made from its client id, to check on the first deployment), so the server needs no Microsoft Graph permission. Client ids differ per environment, so the users are not a migration. Both steps run in one container of the `migrate` stage of the API's Dockerfile: `migrate.sh` runs `efbundle --connection`, then `dotnet Baseline.Api.dll database-users`. That command reads `ConnectionStrings__Sql`, `DatabaseUsers__Api__Name`, `DatabaseUsers__Api__ClientId`, `DatabaseUsers__Sweeper__Name` and `DatabaseUsers__Sweeper__ClientId` from the environment, refuses a missing, malformed or equal setting, and prints no client id.
  - The API's identity is a user with read and write on the tables, through Row-Level Security.
  - The sweeper uses a second user-assigned identity of the API app. With two identities on one app, every client in the API names its identity's client id: SQL, Service Bus, Storage, Key Vault, telemetry and the scale rules. Its database user is a member of the role `sweeper`, which may only execute the sweeper's stored procedures and has no right on any table ([ADR-0010](../../../docs/adr/0010-identity-users-and-consent.md), point 6).
- **Row-Level Security** through `SESSION_CONTEXT`, set read-only by a connection interceptor when a connection opens:
  - Tables with `UserId`: a row is visible and writable when `UserId` equals `SESSION_CONTEXT(N'UserId')`, or when the caller is a member of `sweeper`. The sweeper reaches rows only through its procedures, because it has no table rights.
  - `User` (key `Id`): visible when `Id` equals `SESSION_CONTEXT(N'UserId')`, or `ExternalId` equals `SESSION_CONTEXT(N'ExternalId')`. Sign-in sets only `ExternalId`, finds the user, then works with `UserId`. Consent makes the new `userId` first and opens its connection with both values set, so the `User` and `Consent` inserts pass the block predicates.
  - A connection with nothing set sees no rows.
- **New tables:** `User` (`Id`, `ExternalId` unique, `Issuer`, `CreatedAt`), `Consent` (`UserId`, `TextVersion`, `GivenAt`; unique on `UserId` and `TextVersion`), `DailyUsage` (`UserId`, `Day` as a UTC date, `Imports`; key on both, the day's row made with `MERGE … WITH (HOLDLOCK)` so two first imports of a day cannot collide). The changes of task 7.2 of the archived change come with the review calls. `docs/data-model.md` is updated in the same pull requests.
- **The firewall** allows Azure services, because Container Apps without a virtual network have no fixed address. Entra-only authentication and the database users are the boundary; a private network is extra paid networking that ADR-0004 rules out.
- **CI** applies every migration to an empty SQL Server container and runs the isolation test and the sweeper role test there.

### Sign-in, session and antiforgery

- **Microsoft.Identity.Web** with OpenID Connect against the External ID tenant, token saving off. The API authenticates with a certificate from Key Vault ([ADR-0010](../../../docs/adr/0010-identity-users-and-consent.md), point 3).
- **The session cookie** is `__Host-baseline-session`: `HttpOnly`, `Secure`, `SameSite=Lax`, path `/`, 8 hours, sliding. Data Protection keys are kept in a blob container `keys`, wrapped by a key in Key Vault.
- **Before consent** there is no `User` row, so the encrypted cookie carries the sign-in's `oid` and issuer, and nothing else. After consent it is issued again with `userId` only. ADR-0015 lists where the `oid` is stored and logged; the cookie stores nothing on our side and is not logged. The owner accepted this within ADR-0015 (decision 5).
- **The antiforgery token** (task 7.3 of the archived change): `GET /api/me` answers who is signed in, whether consent is needed, and an antiforgery token. The UI keeps the token in memory and sends it in `X-Antiforgery-Token`, the name the contract already uses. A token is tied to the session's identity, so the UI calls `GET /api/me` again after consent. `POST /signout` needs the token too.
- **The consent version**: the text and its version live in the UI's locale files ([ADR-0002](../../../docs/adr/0002-languages-dotnet-python-and-typescript.md), point 4). The API knows the current version from configuration (`Consent:CurrentVersion`), and a test fails when it differs from the version in the locale file.
- **Accounts:** the owner invites each person by e-mail in the admin center without the Microsoft e-mail, sends a link with a `domain_hint` for Google, and keeps self-service sign-up off (`isSignUpAllowed: false`). Microsoft documents this path (checked 2026-12-08, Microsoft Learn, "Route invited users to an external identity provider"; the value of `domain_hint` for Google, a person without a Google account, and whether the page is preview: to check in the tenant). The runbook ([infra/README.md](../../../infra/README.md)) gets the owner's steps.

### Import

- **Masking** is the spike's pipeline and rules ([spikes/browser-sanitiser](../../../spikes/browser-sanitiser/README.md)) moved into `web/src/masking` in TypeScript, in a Web Worker, with PDF.js and Tesseract.js and the Polish language data served from our domain. Two of the spike's known gaps (ADR-0003, "Consequences") are fixed in the move, each with a test: a word joins the nearest row, and the leak check ignores words that lie on a mask box. The third, curved lines on photos that split rows, stays: a photo whose rows split shows it in the masked pages, and the user gives up.
- **A photo over 25 megapixels** is scaled down in the browser before masking, so the page fits the limit.
- **Tests** run the rules on OCR output fixtures (words and boxes as JSON), not on images, so they run in Vitest without OCR. The same fixtures test the checker's rules. Images for the shape check are drawn by the tests at run time; none is committed (AGENTS.md, "Never", point 4).
- **The user's review of masked pages**: each page is shown masked; the user sends them all or gives up. Drawing extra boxes waits for U4 (decision 2).
- **The ZIP** has `manifest.json` and `pages/{sha256}.png`, every entry stored without compression. The manifest has `schemaVersion`, `order`, `keptRegions` and `originalSha256`. `keptRegions` has one entry per page in the order of `order`; each region has `kind` (`table` or `date`) and `x`, `y`, `w`, `h` as fractions of the page, like the boxes of `text.v1`. This change is the first release of `manifest.v1`, so the new fields are required in v1.
- **Pages are plain:** 8-bit grayscale or RGB (colour type 0 or 2), and only the chunks `IHDR`, `IDAT` and `IEND`. No palette, no alpha channel, no `tRNS`: transparency could hide content that the extractor would read after it converts the page to RGB. The API refuses any other page, and the checker refuses it again. Browsers write RGBA PNGs from a canvas, so the UI encodes each page itself (a small PNG encoder in the worker) from the canvas pixels as 8-bit RGB, then hashes it.
- **Upload:** `POST /api/documents` with the ZIP as the body (`application/zip`).
  1. Validate without decoding: stored entries only, known names, number of pages, PNG signature, colour type and dimensions from the header, each page's hash, the manifest against its schema and its regions against `order`. A failure is 422 with the rule, and nothing is stored.
  2. Write the ZIP to `incoming/{userId}/{docId}/{verId}.zip`, with ids made before any write.
  3. One transaction: insert or find the `Document`; on a unique-index conflict with a parallel first import, read the winner's row and go on. Lock it with `UPDLOCK`. Then:
     - a live version with the same ZIP hash: 200 with that version; the new blob is deleted;
     - a version `Uploaded`: 409; the new blob is deleted;
     - else count the import (the day's row, then `UPDATE DailyUsage … WHERE Imports < @limit`); zero rows is 429: the transaction rolls back, also a `Document` row it inserted, and the blob is deleted. Then create the version `Uploaded`, delete the document's `Failed` versions, and set older `Blocked` and `PendingReview` versions to `Superseded`.
  4. After the commit: send `CheckRequested`, delete the blobs of the deleted versions, answer 202. A crash before the send is the sweeper's to repair; a blob left by a crash is removed by the lifecycle rule of `incoming` or the orphan sweep of a later change ([ADR-0012](../../../docs/adr/0012-deletion-and-retention.md)).
- **Same file again:** `POST /api/documents/lookup` with `{ "originalSha256": "…" }` before masking. It answers 200 with `{ "document": … }`, where the document is the same item as in `GET /api/documents`, or `null`; a missing or malformed hash (not 64 lowercase hex characters) is 422 `/problems/invalid-lookup`, and an unknown file is not an error in the logs. Like every `POST`, it needs the antiforgery token, and nothing caches it. A known document is offered as "already imported", with a link to its newest version. ADR-0006 (point 3) writes the lookup as `GET /documents?originalSha256=…`; the rule it decides, a hash lookup before masking, stays, and only the form of the call changes (decision 6). An ADR states rules, not the calls that carry them out (AGENTS.md, "How to work"), so this change proposes no new ADR; the owner may ask for one.
- **Status:** the documents page polls `GET /api/documents` every few seconds while a version is `Uploaded`, and stops otherwise.

### Checker

- **`services/checker`**, Python, one container, scaled on the `check` queue like the extractor. It reuses the extractor's service frame (receiver, lock renewal, retries, logging) where it can.
- **Order:** read the ZIP; refuse a page over 25 megapixels or with alpha, by its header, as `Failed (integrity)`; check every page; then copy to `clean`, delete `incoming`, send `ExtractRequested`; or delete `incoming` and send `Blocked`.
- **Shape check:** decode each page as the extractor will (8-bit RGB). Outside the kept regions, every pixel is white background or part of a solid mask box. Anything else blocks.
- **OCR check:** Tesseract with Polish data, in memory. Inside a `date` region only a date field; inside a `table` region no valid PESEL, no number of 7 or more digits, no line naming a person. The rules are a Python module tested on the same fixtures as the TypeScript rules.
- **`Blocked`** carries `regions[]` of `{ page, x, y, w, h, rule }`: the page number in `order` (from 1), fractions as in the manifest, and the code of the rule that fired. No text.
- **Resume:** `incoming` gone and `clean` present: send `ExtractRequested` again. Both gone: complete and do nothing (a deleted or blocked version). A ZIP that does not match its manifest: delete `incoming`, `Failed (integrity)`.

### Status consumer and sweeper

- **A hosted service in the API** receives `status`. It sets the user from the message before it touches SQL.
  - `Blocked` and `Failed`: forward-only updates from `Uploaded`.
  - `Extracted`: read the `text` blob (path from the message's ids, checked against the version's user). No blob: complete and ignore, as in U2. Then one transaction: update the version from `Uploaded` to `PendingReview` with its `DocumentDates`, insert `Extraction` and `LabResult` rows. Zero rows updated: roll back, complete.
  - A paused database: the handler retries within one delivery, renewing the lock, for up to a configured time (2 minutes, a starting value) while serverless SQL resumes ([ADR-0004](../../../docs/adr/0004-serverless-hosting-and-operations.md), point 6). Then, or on another error, it abandons, so Service Bus delivers again; after the queue's delivery limit the message is dead-lettered, which raises the alert. HTTP calls answer 503 with `Retry-After` while the database wakes.
- **The sweeper** runs once when the API starts, then every 5 minutes while it is awake, so the daily cron wake-up always runs it ([ADR-0005](../../../docs/adr/0005-asynchronous-import-pipeline.md), point 7). It resends and times out stuck versions, logging `VersionFailed` for each timeout, and logs `CertificateExpiring` when the sign-in certificate expires within 30 days, reading its expiry with the API's identity; after a cold start the event can repeat, which is accepted ([ADR-0004](../../../docs/adr/0004-serverless-hosting-and-operations.md), point 7). Deletion markers come with U8 and U10.

### Review and results

- **The review calls** implement [review-contract](../../specs/review-contract/spec.md), with the data-model changes of task 7.2 and the diagram of task 7.1. The computed flag is made in .NET from the value and the range as printed, for numeric values only, on every read; it is derived, so it is not stored.
- **Approved results:** `GET /api/results` returns every result of the user's `Approved` versions, newest `collectedAt` first, with the printed name, value, unit, range text, the laboratory's flag, the computed flag, `collectedAt`, `collectedHasTime` and the `docId`. No paging: one person has hundreds of results, not thousands.
- **Dates as printed** (decision 7): `CollectedAt` is stored with the offset of the laboratory's zone (docs/data-model.md), and the API returns it with that offset. Both the review screen and the results list show the day, and the time when the document gives one, as the instant carries them, without converting to the browser's zone. A user outside Poland sees the time the laboratory printed, the same on both screens.

### Deployment

- **New resources in `infra/main.bicep`:** a SQL logical server with one serverless database under the free offer, a Key Vault (RBAC, purge protection), a `keys` blob container, the API and checker container apps, the migration job, and their identities, with the roles listed in the deployment spec.
- **Order in the Deploy workflow:** build the images and the bundle; deploy the Bicep with the API's current image; set the job's new image, run it and wait; then update the API to its new image. A failed job stops the workflow, and the old API keeps serving.
- **Resource locks** on the SQL server and the Key Vault, as on the storage account.
- **Alerts:** a message in any dead-letter queue (ADR-0004, point 7, not built yet), the SQL free allowance, and one log alert on the events `AccountDeleted`, `ConsentDeclined`, `CertificateExpiring` and `VersionFailed`. The status consumer and the sweeper log `VersionFailed` with the ids and the reason whenever a version ends in `Failed`.
- **The smoke test** keeps its path through the extractor ([ADR-0019](../../../docs/adr/0019-deployment-with-bicep-and-a-smoke-test.md), point 6) and gets two more steps. The checker step builds, in the test, a ZIP of one blank white page with no kept regions, which passes both checks by construction, writes it to `incoming` for the test user, sends `CheckRequested` and waits until the ZIP is in `clean` and gone from `incoming`. The extractor then fails it with `no_results`, for the price of one page, and the API ignores the message because the test user has no version. The API step calls `GET /api/health` and checks the security headers.

## Risks and trade-offs

- **Two implementations of the masking rules** (TypeScript and Python) can drift. Shared fixtures keep them in step; the synthetic documents test both later.
- **The cold start** of the API, the checker and the extractor adds up on the first import of a day. Accepted by ADR-0004; the documents page shows "processing".
- **No deletion by the user.** A document imported now can be removed only by the owner by hand in Azure until U8 exists (decision 1).
- **A blocked document stays in the list.** Fixing it means changing the file, which makes a new document; the blocked one stays until U8.
- **A version whose extraction fails** is retried by importing the same file again: after any `Failed`, the same ZIP makes a new version ([ADR-0016](../../../docs/adr/0016-retry-replaces-a-failed-version.md)). Reprocessing from the checked ZIP, without masking again, waits for U9.

## Owner decisions

Decided by the owner on 2026-12-10, in the review of this change.

1. **A G5 exception until U8 and U10: accepted.** G5 needs deletion that reaches every store, and withdrawing consent must delete the account ([ADR-0010](../../../docs/adr/0010-identity-users-and-consent.md), point 9). Neither exists in this change. The owner is the only user until U8 and U10 exist, and nobody else is invited before that. The consent text of this release promises no deletion that does not exist.
2. **The masked pages, send or give up: accepted as a temporary deviation until U4.** ADR-0003 (point 2 and zone rule 7) lets the user draw extra boxes; that waits for U4. The review of the pages, the safeguard for a bare name in the table, stays.
3. **The checker runs both checks of ADR-0003, point 5: accepted.** "Minimal" means the shape check and the OCR check, nothing more. The shape check alone would not catch a PESEL inside a kept table.
4. **The sweeper is in this change, as its last part: accepted.** Without it, a lost `CheckRequested` leaves a version `Uploaded` for good, and the document refuses every new version with 409.
5. **The `oid` in the cookie before consent: accepted within ADR-0015**, because the cookie is neither stored nor logged by us. The `Cookie` header is never put into telemetry.
6. **The hash lookup in the body, not the URL.** Dropping query strings from our own request telemetry does not cover the ingress access logs, a later firewall or front door, the full URL in OpenTelemetry, or error reports. The lookup is `POST /api/documents/lookup` with the hash in the body: bodies are not logged by default, a `POST` is not cached, and antiforgery covers it.
7. **Dates as printed on both screens.** The results list shows `collectedAt` as the review screen does, in the laboratory's zone, not the user's, so one result never shows two different times.
