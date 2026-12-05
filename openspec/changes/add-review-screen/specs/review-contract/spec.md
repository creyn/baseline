## ADDED Requirements

### Requirement: The HTTP contract of the review

`contracts/api.v1.openapi.json` SHALL describe, in OpenAPI 3.1, the read of the version under review and its approval, and no other call. Every call SHALL use the session cookie only ([ADR-0010](../../../../docs/adr/0010-identity-users-and-consent.md)), and every identifier SHALL be a UUIDv7 ([ADR-0015](../../../../docs/adr/0015-internal-user-id-and-log-identifiers.md)). It SHALL NOT carry the words or an image of a page, and no field SHALL hold the user's id.

#### Scenario: The calls

- **WHEN** the paths of the file are listed
- **THEN** they are `GET /documents/{docId}/versions/{verId}/review` and `POST /documents/{docId}/versions/{verId}/approve`

#### Scenario: Names shared with text.v1

- **WHEN** a field means the same as in `text.v1` (name, value, unit, range, flagPrinted, flag, material, condition, collectedHasTime, and the fields of an unread place)
- **THEN** it has the same name and the same definition

### Requirement: Approval with a rowVersion

The review response SHALL carry a `rowVersion`, and the approval request SHALL carry it back. The API SHALL approve only a version that is `PendingReview` with that `rowVersion`, and answer 409 otherwise ([ADR-0006](../../../../docs/adr/0006-document-lifecycle-and-review.md), point 6).

#### Scenario: A valid approval

- **WHEN** an approval carries the `rowVersion` of a `PendingReview` version
- **THEN** the answer is 200 with status `Approved`

#### Scenario: A second approval

- **WHEN** a version that was approved is approved again
- **THEN** the answer is 409 with `versionStatus` `Approved`, and nothing is written

### Requirement: At least one accepted result, and no open unread place

The API SHALL answer 422 with `/problems/invalid-approval` and write nothing when no result is accepted or entered, when an unread place is in neither `entered` nor `dismissed`, or when an accepted result has no `collectedAt`.

#### Scenario: Every result rejected

- **WHEN** `rejected` holds every result and `entered` is empty
- **THEN** the answer is 422 and its `errors` hold the code `noAcceptedResult`

#### Scenario: An open place

- **WHEN** an unread place is in neither `entered` nor `dismissed`
- **THEN** the answer is 422 and its `errors` hold the code `unreadOpen`

### Requirement: Errors are problem details

Errors SHALL be `application/problem+json` as in RFC 9457, with `type`, `title` and `status` (the HTTP status). A 409 SHALL add `versionStatus` and `rowVersion`, and a 422 SHALL add `errors` with a JSON Pointer and a code. A problem SHALL NOT hold a value, a name or any text of a document.

#### Scenario: A conflict

- **WHEN** the API answers 409
- **THEN** the body has `status` 409, `versionStatus` and `rowVersion`

#### Scenario: Another user's version

- **WHEN** a version belongs to another user
- **THEN** the answer is 404, the same as for a version that does not exist

### Requirement: Examples that the tests check

Every message in the file SHALL have an example in `contracts/examples/` named `api.v1.{name}.json`, and `contracts/test_contracts.py` SHALL validate each against its schema in the file, and fail on an unknown field or a missing `rowVersion`.

#### Scenario: The examples are valid

- **WHEN** the contracts tests run
- **THEN** every `api.v1.*` example validates against its schema in the OpenAPI file

#### Scenario: A broken example

- **WHEN** an example has a field the schema does not list
- **THEN** the tests fail
