## ADDED Requirements

### Requirement: The date as printed

The review screen SHALL show `collectedAt` as printed: the day, and the time only when `collectedHasTime` is true, as the instant carries them in the laboratory's zone, without converting to the browser's zone. The results list shows it the same way (spec `results-list`).

#### Scenario: A user in another time zone

- **WHEN** a result has `collectedAt` 2026-04-10T07:25:00+02:00 with a time, and the browser is in UTC
- **THEN** the date field shows 2026-04-10 07:25

## MODIFIED Requirements

### Requirement: Approve with the rowVersion shown

Approval SHALL send `POST /documents/{docId}/versions/{verId}/approve` with the `rowVersion` from the review response, unchanged, and with the antiforgery token in a header ([ADR-0013](../../../../../docs/adr/0013-application-security-baseline.md), point 1). The header is `X-Antiforgery-Token`, and the UI gets the token from `GET /api/me` (spec `identity`); the UI holds the token in memory only. After a 200 the screen SHALL show the version as approved.

#### Scenario: The antiforgery token is sent

- **WHEN** the approval request is sent
- **THEN** it carries the antiforgery token header

#### Scenario: The token is refused

- **WHEN** the approval gets 400 `/problems/antiforgery-token`
- **THEN** the screen shows a message that the page must be reloaded, keeps the form and does not show the version as approved

#### Scenario: Approve

- **WHEN** the user approves a valid review
- **THEN** one request is sent with the `rowVersion` the review returned, and the screen shows "approved"

#### Scenario: The request has no content of the page

- **WHEN** the approval request is sent
- **THEN** it holds identifiers, the user's changes and the confirmed mappings, and no page image and no words of the page
