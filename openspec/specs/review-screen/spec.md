# review-screen

## Purpose

The screen where a person checks the results read from one version of a document, corrects them, enters what was not read, and approves the version (U3).

## Requirements

### Requirement: Show the results of one version

The review screen SHALL show every result of one version under review, with its name, value, unit, reference range and the laboratory's flag. It SHALL read the version with `GET /documents/{docId}/versions/{verId}/review` and show nothing that call did not return.

#### Scenario: Results are shown

- **WHEN** the review of a version with three results opens
- **THEN** the screen lists three rows, each with name, value, unit, reference range and flag

#### Scenario: A result without a unit or a flag

- **WHEN** a result has `unit` null and `flag` null
- **THEN** the row shows no unit and no flag, and no word such as "null"

#### Scenario: The computed flag differs

- **WHEN** `flag` and `computedFlag` of a result differ
- **THEN** the row shows both and says in words that they differ, not by colour alone

### Requirement: Mark results to check

The screen SHALL mark a result with `lowConfidence` true as one to check, with text and not by colour alone. Every result SHALL still be reviewed ([ADR-0018](../../../docs/adr/0018-unread-results-and-low-confidence-words.md)).

#### Scenario: A low-confidence result

- **WHEN** a result has `lowConfidence` true
- **THEN** its row carries a visible text mark, and a row with `lowConfidence` false carries none

### Requirement: Accept or reject a row

Every row SHALL start accepted. The user SHALL be able to reject a row and accept it again. Rejected rows SHALL be sent in `rejected` and no other row SHALL be.

#### Scenario: Reject a row

- **WHEN** the user rejects one of three rows and approves
- **THEN** the approval request has that result's id in `rejected` and no other

### Requirement: Correct a value

The user SHALL be able to correct the value, unit, range and date of a row. A value SHALL accept a decimal comma and a decimal dot, with an optional `<` or `>`, and the printed words of a text result. A changed or entered value that mixes other text into digits SHALL be refused with a message next to the field, and the approve button SHALL stay off while a field is in error. A corrected field SHALL be sent in `corrections` as typed, and an unchanged field SHALL NOT.

#### Scenario: A decimal comma

- **WHEN** the user enters `12,5` as a value
- **THEN** the field is valid and the request carries `"value": "12,5"`

#### Scenario: A decimal dot

- **WHEN** the user enters `12.5` as a value
- **THEN** the field is valid and the request carries `"value": "12.5"`

#### Scenario: A value that is not a number or a printed word

- **WHEN** the user enters `12,5,3` as a value
- **THEN** a message appears next to the field and the approve button is off

#### Scenario: An empty value

- **WHEN** the user clears the value
- **THEN** the field is refused and the approve button is off

#### Scenario: A result with no collection date

- **WHEN** a result has `collectedAt` null
- **THEN** the row asks for a date, and the approve button is off until the date is entered or the row is rejected

### Requirement: Unread places

For each place in `unread` the screen SHALL show its page and ask the user to enter the result by hand or to dismiss the place ([ADR-0018](../../../docs/adr/0018-unread-results-and-low-confidence-words.md)). The screen SHALL NOT show any text the model gave for it. The approve button SHALL stay off while a place is neither entered nor dismissed.

#### Scenario: Enter a result by hand

- **WHEN** the user fills the name, value and date of a place and confirms
- **THEN** the place counts as entered, and the request carries one item in `entered` with that place's `unreadOrdinal`

#### Scenario: Dismiss a place

- **WHEN** the user dismisses a place
- **THEN** the place counts as dismissed, and its ordinal is in `dismissed`

#### Scenario: An open place blocks approval

- **WHEN** one place is neither entered nor dismissed
- **THEN** the approve button is off and the screen says how many places are open

### Requirement: At least one accepted result

The approve button SHALL be off when no result is accepted or entered. When the user has rejected every row and has no entered result, the screen SHALL say there is nothing to approve and offer to delete the document or reprocess it ([ADR-0006](../../../docs/adr/0006-document-lifecycle-and-review.md), point 5).

#### Scenario: Every row rejected

- **WHEN** the user rejects every row
- **THEN** the approve button is off and the screen says "nothing to approve"

#### Scenario: A rejected row is accepted again

- **WHEN** the user rejects the only row and then accepts it again
- **THEN** the approve button is on

### Requirement: Approve with the rowVersion shown

Approval SHALL send `POST /documents/{docId}/versions/{verId}/approve` with the `rowVersion` from the review response, unchanged, and with the antiforgery token in a header ([ADR-0013](../../../docs/adr/0013-application-security-baseline.md), point 1). ADR-0013 names neither the header nor where the UI gets the token, so both are to check; the UI holds the token in memory only. After a 200 the screen SHALL show the version as approved.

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

### Requirement: A 409 shows the current state

On a 409, from the review call or from the approval, the screen SHALL read `versionStatus` and `rowVersion` from the problem and act on `versionStatus`. Nothing SHALL be treated as approved by this answer unless `versionStatus` is `Approved`.

| `versionStatus` | The screen |
|---|---|
| `PendingReview` | On an approval: reloads the review with the new `rowVersion`, keeps the form for the results that still exist, and shows a message that the version changed. On the read: a message that the version changed, with a retry button (the read never answers this in the contract). |
| `Approved` | Shows the approved state. On an approval (also a retry) it counts as done, without an error. |
| `Uploaded` | Says the document is still being processed, offers no approval, and offers a retry of the read. |
| `Blocked`, `Failed` | Says there is nothing to review here, offers no approval, and offers the way back to the document. |
| `Superseded` | Says a newer version replaced this one, offers no approval, and links to the document's page, which shows the newest version ([ADR-0006](../../../docs/adr/0006-document-lifecycle-and-review.md), point 1); the problem carries no newer id. |
| `Archived` | Says a newer version was approved and this one is kept as history, offers no approval, and offers the way back to the document. |

#### Scenario: Approved in another tab

- **WHEN** the approval gets 409 with `versionStatus` `Approved`
- **THEN** the screen shows the version as approved, without an error

#### Scenario: Changed meanwhile

- **WHEN** the approval gets 409 with `versionStatus` `PendingReview` and a new `rowVersion`
- **THEN** the review is reloaded, the form keeps the user's changes where the same results still exist, and a message says the version changed

#### Scenario: Superseded

- **WHEN** the approval gets 409 with `versionStatus` `Superseded`
- **THEN** the screen says a newer version replaced this one and offers no approval

#### Scenario: Still processing

- **WHEN** the review call gets 409 with `versionStatus` `Uploaded`
- **THEN** the screen says the document is still being processed, shows no rows and offers no approval

#### Scenario: Nothing to review

- **WHEN** the review call gets 409 with `versionStatus` `Blocked` or `Failed`
- **THEN** the screen says there is nothing to review here and offers no approval

#### Scenario: Archived

- **WHEN** the review call gets 409 with `versionStatus` `Archived`
- **THEN** the screen says a newer version was approved and offers no approval

#### Scenario: Already approved on open

- **WHEN** the review call gets 409 with `versionStatus` `Approved`
- **THEN** the screen shows the approved state

### Requirement: Nothing is approved twice

The screen SHALL send at most one approval at a time, and the approve button SHALL be off while a call runs. A retry after a lost response SHALL end in the approved state and not in an error.

#### Scenario: A double click

- **WHEN** the user clicks the approve button twice in quick succession
- **THEN** one request is sent

#### Scenario: The response is lost

- **WHEN** the first approval succeeded but its response was lost, and the user retries and gets 409 with `versionStatus` `Approved`
- **THEN** the screen shows the version as approved

### Requirement: Loading and error states

While the review loads, the screen SHALL show a loading state. When a call fails, it SHALL show an error with a retry button and keep the user's changes in the form. 401, 404, 500 and 503 SHALL each have a message of their own. One retry rule applies (the numbers are starting values). The review call SHALL be retried by itself after a 500 or 503 at most 2 times (3 tries in all). The approval SHALL be retried by itself once after a 500 or 503. Both SHALL wait for `Retry-After` when the answer gives it, up to 30 seconds (a starting value). Then the message with the retry button appears; after a longer `Retry-After` it appears at once, without waiting. The automatic retry of the approval is safe, because approval is idempotent through `rowVersion`: a 500 may or may not have written, and a second try either writes once or gets 409 with `versionStatus` `Approved`.

#### Scenario: Loading

- **WHEN** the review call is in flight
- **THEN** the screen shows a loading state and no rows

#### Scenario: The service is down

- **WHEN** the review call returns 503
- **THEN** the screen shows an error with a retry button, and a retry sends the call again

#### Scenario: Service down, with a wait

- **WHEN** the review call returns 503 with `Retry-After: 2`
- **THEN** the screen waits at least 2 seconds before the next try, and after 3 failed tries in all shows the error with a retry button

#### Scenario: A very long Retry-After

- **WHEN** the review call returns 503 with `Retry-After: 31`
- **THEN** the screen sends no automatic retry and shows the error with a retry button at once

#### Scenario: An error or an outage on the approval

- **WHEN** the approval returns 500 or 503
- **THEN** the screen sends one more approval by itself; if that also fails, it shows a message with a retry button and does not show the version as approved

#### Scenario: The retry finds it approved

- **WHEN** the first approval wrote the result but answered 500, and the automatic retry gets 409 with `versionStatus` `Approved`
- **THEN** the screen shows the version as approved

#### Scenario: Not found

- **WHEN** the review call returns 404
- **THEN** the screen says the document is not available and offers the way back to the list

#### Scenario: A rejected approval

- **WHEN** the approval returns 422
- **THEN** the screen shows the problem, keeps the form and does not show the version as approved

### Requirement: Texts and secrets

Every text the user sees SHALL be in Polish and in a locale file, as ADR-0002 (point 4) requires. The UI SHALL hold no access token and no key (the antiforgery token is kept in memory only), and SHALL store no result, name or page in the browser's storage.

#### Scenario: A literal text

- **WHEN** a component renders a text
- **THEN** the text comes from a locale file, and a test fails on a literal text in a component

#### Scenario: Storage

- **WHEN** a review is opened and approved
- **THEN** `localStorage` and `sessionStorage` are unchanged
