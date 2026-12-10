## MODIFIED Requirements

### Requirement: The HTTP contract of the review

`contracts/api.v1.openapi.json` SHALL describe, in OpenAPI 3.1, the read of the version under review and its approval, and the calls of the specs `identity`, `import` and `results-list`. Every call except `GET /me` and `GET /health` SHALL use the session cookie `__Host-baseline-session` ([ADR-0010](../../../../../docs/adr/0010-identity-users-and-consent.md)), every POST SHALL also need the antiforgery token in the header `X-Antiforgery-Token` ([ADR-0013](../../../../../docs/adr/0013-application-security-baseline.md), points 1 and 7), and every identifier SHALL be a UUIDv7 ([ADR-0015](../../../../../docs/adr/0015-internal-user-id-and-log-identifiers.md)). The read SHALL use SQL only: every field of the response has a source in `docs/data-model.md` and none depends on the text blob. It SHALL NOT carry the words or an image of a page, nor a list of pages, and no field SHALL hold the user's id. The API SHALL live under the prefix `/api` (`servers` in the file; the paths stay as they are), so that the UI's own paths, such as the review page, never collide with it. A date read from a document, such as `collectedAt`, SHALL be returned with the offset it was stored with, never converted to UTC, because the UI shows it as printed.

#### Scenario: The calls

- **WHEN** the paths of the review are listed
- **THEN** they are `GET /documents/{docId}/versions/{verId}/review` and `POST /documents/{docId}/versions/{verId}/approve`, and the file's other paths belong to the specs `identity`, `import` and `results-list`

#### Scenario: Names shared with text.v1

- **WHEN** a field means the same as in `text.v1` (name, value, unit, range, flagPrinted, flag, material, condition, collectedAt, collectedHasTime, lowConfidence, the box, and the page and fields of an unread place)
- **THEN** it has the same name and the same definition

#### Scenario: The printed offset

- **WHEN** a result was stored with `collectedAt` 2026-04-10T07:25:00+02:00
- **THEN** the review and the results list return 2026-04-10T07:25:00+02:00, not 2026-04-10T05:25:00Z

#### Scenario: The antiforgery token

- **WHEN** the approval has no antiforgery token header, or a wrong one
- **THEN** the answer is 400 `/problems/antiforgery-token` and nothing is written
