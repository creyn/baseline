## ADDED Requirements

### Requirement: Sign-in through Entra External ID

The API SHALL run the sign-in with OpenID Connect against the External ID tenant, as the backend for frontend. Tokens MUST NOT reach the browser. A person without an account in the tenant MUST NOT be able to create one ([ADR-0010](../../../../../docs/adr/0010-identity-users-and-consent.md), point 1).

#### Scenario: A call without a session

- **WHEN** a call under `/api` other than `/api/me` and `/api/health` arrives without a valid session cookie
- **THEN** the answer is 401 and nothing is read or written

#### Scenario: Starting the sign-in

- **WHEN** the UI sends the browser to `/signin` with a return path
- **THEN** the API starts the OpenID Connect flow, and after it returns to that path, which MUST be a path of our own domain

### Requirement: The session cookie

The session SHALL be a cookie named `__Host-baseline-session`, `HttpOnly`, `Secure`, `SameSite=Lax`, with path `/`, lasting 8 hours and extended by every request. Its keys SHALL survive a restart of the API.

#### Scenario: The API restarts

- **WHEN** the API scales to zero and starts again within the 8 hours
- **THEN** the cookie is still accepted

#### Scenario: An open redirect

- **WHEN** the return path of `/signin` is an absolute address of another site
- **THEN** the sign-in returns to `/` instead

### Requirement: The current user and the antiforgery token

`GET /api/me` SHALL answer whether the person is signed in, whether they must give consent, and an antiforgery token. Every `POST`, `PUT` and `DELETE` under `/api`, and `POST /signout`, SHALL require that token in the header `X-Antiforgery-Token` and SHALL answer 400 `/problems/antiforgery-token` without it. The token is tied to the session's identity: after consent the UI SHALL ask `GET /api/me` for a new one.

#### Scenario: A state-changing call without the token

- **WHEN** a signed-in person sends `POST /api/documents` without `X-Antiforgery-Token`
- **THEN** the answer is 400 `/problems/antiforgery-token` and nothing is written

#### Scenario: A token of another session

- **WHEN** the token was issued for another session
- **THEN** the answer is 400 `/problems/antiforgery-token`

#### Scenario: The token after consent

- **WHEN** consent is given and the cookie is issued again
- **THEN** the UI reads a new token from `GET /api/me` before its next state-changing call

### Requirement: Consent before anything is stored

A signed-in person without consent to the current text version SHALL see the consent text and MUST NOT be able to import or read results. The API SHALL know the current version from configuration, and a test SHALL fail when it differs from the version in the UI's locale file. Giving consent SHALL create the `User` row, with our own UUIDv7 as `userId` and the `oid` in `ExternalId`, and a `Consent` row with the text version and the time, in one transaction. A person who does not consent leaves nothing stored.

#### Scenario: First sign-in

- **WHEN** a person signs in for the first time
- **THEN** `GET /api/me` says consent is needed, and every call except `GET /api/me`, `POST /api/consent` and sign-out answers 403

#### Scenario: Consent given twice

- **WHEN** `POST /api/consent` arrives twice for the same person, also at the same time
- **THEN** there is one `User` row and one `Consent` row for that version, and the second call answers as the first

#### Scenario: The session after consent

- **WHEN** consent is given
- **THEN** the cookie is issued again with `userId` and without the `oid`

### Requirement: Every user sees only their own data

Every query SHALL filter by the signed-in user, and Row-Level Security SHALL filter every table with `UserId` again by the user set on the connection; `User` is filtered by its `Id`, or by `ExternalId` during sign-in and consent. A connection without a user SHALL see no rows. Only the sweeper's database role MAY see rows of every user, and only through its stored procedures. A CI test SHALL prove all of this for users, documents, versions, extractions and results.

#### Scenario: Another user's version

- **WHEN** a user asks for a version of another user by its ids
- **THEN** the answer is 404, the same as for a version that does not exist

#### Scenario: A query without the filter

- **WHEN** a test runs a query without the user filter for user A
- **THEN** Row-Level Security returns only user A's rows

### Requirement: Security baseline on every response

Every response SHALL carry the Content Security Policy, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer` of [ADR-0013](../../../../../docs/adr/0013-application-security-baseline.md), point 2. A response with health data SHALL carry `Cache-Control: no-store`.

#### Scenario: Headers in CI

- **WHEN** the CI test calls `/`, `/api/me` and `/api/results`
- **THEN** each response has every header, and the results have `Cache-Control: no-store`

### Requirement: Identifiers in logs

Every log entry, request telemetry item and error report SHALL carry `userId`, `docId` and `verId` where they apply, and the trace context, and MUST NOT carry the `oid`, an e-mail address, the `Cookie` or `Set-Cookie` header, or any content of a document ([ADR-0015](../../../../../docs/adr/0015-internal-user-id-and-log-identifiers.md)).

#### Scenario: A failed sign-in

- **WHEN** a sign-in fails
- **THEN** the log entry has the error and the trace context, and no `oid` or e-mail address

#### Scenario: The cookie before consent

- **WHEN** a request with the session cookie that holds the `oid` is logged, or fails with an error report
- **THEN** neither the request telemetry nor the error report holds the `Cookie` header, and no response's `Set-Cookie` header is recorded
