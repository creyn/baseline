## ADDED Requirements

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
- **THEN** the row shows both and says in words that they differ

### Requirement: Mark results to check

The screen SHALL mark a result with `lowConfidence` true as one to check, with text and not by colour alone. Every result SHALL still be reviewed ([ADR-0018](../../../../docs/adr/0018-unread-results-and-low-confidence-words.md)).

#### Scenario: A low-confidence result

- **WHEN** a result has `lowConfidence` true
- **THEN** its row carries a visible text mark, and a row with `lowConfidence` false carries none

### Requirement: Accept or reject a row

Every row SHALL start accepted. The user SHALL be able to reject a row and accept it again. Rejected rows SHALL be sent in `rejected` and no other row SHALL be.

#### Scenario: Reject a row

- **WHEN** the user rejects one of three rows and approves
- **THEN** the approval request has that result's id in `rejected` and no other

### Requirement: Correct a value

The user SHALL be able to correct the value, unit, range and date of a row. A value SHALL accept a decimal comma and a decimal dot, with an optional `<` or `>`, and the printed words of a text result. A value that mixes other text into digits SHALL be refused with a message next to the field, and the approve button SHALL stay off while a field is in error. A corrected field SHALL be sent in `corrections` as typed, and an unchanged field SHALL NOT.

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

For each place in `unread` the screen SHALL show its page and ask the user to enter the result by hand or to dismiss the place ([ADR-0018](../../../../docs/adr/0018-unread-results-and-low-confidence-words.md)). The screen SHALL NOT show any text the model gave for it. The approve button SHALL stay off while a place is neither entered nor dismissed.

#### Scenario: Enter a result by hand

- **WHEN** the user fills the name, value and date of a place and confirms
- **THEN** the place counts as entered, and the request carries one item in `entered` with that place's `unreadOrdinal`

#### Scenario: Dismiss a place

- **WHEN** the user dismisses a place
- **THEN** the place counts as dismissed, and its ordinal is in `dismissed`

#### Scenario: An open place blocks approval

- **WHEN** one place is neither entered nor dismissed
- **THEN** the approve button is off and the screen says how many places are open

#### Scenario: Only unread places

- **WHEN** the version has no result and one unread place, and the user enters a result there
- **THEN** that entered result counts as accepted and approval is allowed

### Requirement: At least one accepted result

The approve button SHALL be off when no result is accepted or entered. When the user has rejected every row and has no entered result, the screen SHALL say there is nothing to approve and offer to delete the document or reprocess it ([ADR-0006](../../../../docs/adr/0006-document-lifecycle-and-review.md), point 5).

#### Scenario: Every row rejected

- **WHEN** the user rejects every row
- **THEN** the approve button is off and the screen says "nothing to approve"

#### Scenario: A rejected row is accepted again

- **WHEN** the user rejects the only row and then accepts it again
- **THEN** the approve button is on

### Requirement: Approve with the rowVersion shown

Approval SHALL send `POST /documents/{docId}/versions/{verId}/approve` with the `rowVersion` from the review response, unchanged. After a 200 the screen SHALL show the version as approved.

#### Scenario: Approve

- **WHEN** the user approves a valid review
- **THEN** one request is sent with the `rowVersion` the review returned, and the screen shows "approved"

#### Scenario: The request has no content of the page

- **WHEN** the approval request is sent
- **THEN** it holds identifiers, the user's changes and the confirmed mappings, and no page image and no words of the page

### Requirement: A 409 shows the current state

On 409 the screen SHALL read `versionStatus` and `rowVersion` from the problem and show the state of the version. Nothing SHALL be treated as approved by this answer unless `versionStatus` is `Approved`.

#### Scenario: Approved in another tab

- **WHEN** the approval gets 409 with `versionStatus` `Approved`
- **THEN** the screen shows the version as approved, without an error

#### Scenario: Changed meanwhile

- **WHEN** the approval gets 409 with `versionStatus` `PendingReview` and a new `rowVersion`
- **THEN** the review is reloaded, the form keeps the user's changes where the same results still exist, and a message says the version changed

#### Scenario: Superseded

- **WHEN** the approval gets 409 with `versionStatus` `Superseded`
- **THEN** the screen says a newer version replaced this one and offers no approval

### Requirement: Nothing is approved twice

The screen SHALL send at most one approval at a time, and the approve button SHALL be off while a call runs. A retry after a lost response SHALL end in the approved state and not in an error.

#### Scenario: A double click

- **WHEN** the user clicks the approve button twice in quick succession
- **THEN** one request is sent

#### Scenario: The response is lost

- **WHEN** the first approval succeeded but its response was lost, and the user retries and gets 409 with `versionStatus` `Approved`
- **THEN** the screen shows the version as approved

### Requirement: Loading and error states

While the review loads, the screen SHALL show a loading state. When the call fails, it SHALL show an error with a retry button and keep the user's changes in the form. 401, 404 and 503 SHALL each have a message of their own.

#### Scenario: Loading

- **WHEN** the review call is in flight
- **THEN** the screen shows a loading state and no rows

#### Scenario: The service is down

- **WHEN** the review call returns 503
- **THEN** the screen shows an error with a retry button, and a retry sends the call again

#### Scenario: Not found

- **WHEN** the review call returns 404
- **THEN** the screen says the document is not available and offers the way back to the list

#### Scenario: A rejected approval

- **WHEN** the approval returns 422
- **THEN** the screen shows the problem, keeps the form and does not show the version as approved

### Requirement: Texts and secrets

Every text the user sees SHALL be in Polish and in a locale file, as ADR-0002 (point 4) requires. The UI SHALL hold no token and no key, and SHALL store no result, name or page in the browser's storage.

#### Scenario: A literal text

- **WHEN** a component renders a text
- **THEN** the text comes from a locale file, and a test fails on a literal text in a component

#### Scenario: Storage

- **WHEN** a review is opened and approved
- **THEN** `localStorage` and `sessionStorage` are unchanged
