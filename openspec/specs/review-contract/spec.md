# review-contract

## Purpose

The HTTP contract between the UI and the API for the review: read the version under review and approve it, with the errors and the examples that the tests check.

## Requirements

### Requirement: The HTTP contract of the review

`contracts/api.v1.openapi.json` SHALL describe, in OpenAPI 3.1, the read of the version under review and its approval, and no other call. Every call SHALL use the session cookie ([ADR-0010](../../../docs/adr/0010-identity-users-and-consent.md)), the POST SHALL also need the antiforgery token in a header ([ADR-0013](../../../docs/adr/0013-application-security-baseline.md), points 1 and 7), and every identifier SHALL be a UUIDv7 ([ADR-0015](../../../docs/adr/0015-internal-user-id-and-log-identifiers.md)). The read SHALL use SQL only: every field of the response has a source in `docs/data-model.md` and none depends on the text blob. It SHALL NOT carry the words or an image of a page, nor a list of pages, and no field SHALL hold the user's id. The API SHALL live under the prefix `/api` (`servers` in the file; the paths stay as they are), so that the UI's own paths, such as the review page, never collide with it.

#### Scenario: The calls

- **WHEN** the paths of the file are listed
- **THEN** they are `GET /documents/{docId}/versions/{verId}/review` and `POST /documents/{docId}/versions/{verId}/approve`

#### Scenario: Names shared with text.v1

- **WHEN** a field means the same as in `text.v1` (name, value, unit, range, flagPrinted, flag, material, condition, collectedAt, collectedHasTime, lowConfidence, the box, and the page and fields of an unread place)
- **THEN** it has the same name and the same definition

#### Scenario: The antiforgery token

- **WHEN** the approval has no antiforgery token header, or a wrong one
- **THEN** the answer is 400 `/problems/antiforgery-token` and nothing is written

### Requirement: Approval with a rowVersion

The review response SHALL carry a `rowVersion`, and the approval request SHALL carry it back. The API SHALL approve only a version that is `PendingReview` with that `rowVersion`, and answer 409 otherwise ([ADR-0006](../../../docs/adr/0006-document-lifecycle-and-review.md), point 6).

#### Scenario: A valid approval

- **WHEN** an approval carries the `rowVersion` of a `PendingReview` version
- **THEN** the answer is 200 with status `Approved`

#### Scenario: A second approval

- **WHEN** a version that was approved is approved again
- **THEN** the answer is 409 with `versionStatus` `Approved`, and nothing is written

### Requirement: 400 for a malformed request, 422 for a broken rule

A request that fails the schema, has an unknown field or no `rowVersion`, or has a path identifier that is not a UUIDv7, SHALL get 400 `/problems/invalid-request`, and nothing is written. A well-formed request that breaks a rule of the review SHALL get 422 `/problems/invalid-approval`, with the codes and pointers below, and nothing is written. A value text that is not a valid value is a rule (`invalidValue`), not a malformed request. A new code SHALL be added to this table before the API or the mock answers it.

| Code | When | Pointer |
|---|---|---|
| `noAcceptedResult` | no result is left accepted and `entered` is empty | `/rejected` |
| `unreadOpen` | an unread place is in neither `entered` nor `dismissed` | `/dismissed` |
| `unreadUnknown` | an ordinal in `entered` or `dismissed` is not a place of this version | `/entered/{i}/unreadOrdinal` or `/dismissed/{i}` |
| `resultUnknown` | a result id in `corrections` or `rejected` is not a result of this version | `/corrections/{i}/resultId` or `/rejected/{i}` |
| `mappingUnknown` | a mapping's key matches no accepted or entered result of this version | `/mappings/{i}` |
| `collectedAtMissing` | an accepted result has no `collectedAt` and no correction gives one | `/corrections` |
| `invalidValue` | a value, unit or range text is not valid (empty, or other text mixed into digits) | `/corrections/{i}/value`, `/entered/{i}/value` (or `unit`, `range`) |
| `duplicate` | the same place is entered twice, or both entered and dismissed; a result id is in `corrections` or in `rejected` twice, or both corrected and rejected; a mapping key repeats | the second occurrence: `/entered/{i}`, `/dismissed/{i}`, `/corrections/{i}`, `/rejected/{i}` or `/mappings/{i}` |

`i` is the index in the array. A request can have several errors; the API lists all it finds.

#### Scenario: A missing rowVersion

- **WHEN** the approval has no `rowVersion`
- **THEN** the answer is 400 `/problems/invalid-request`

#### Scenario: An identifier that is not a UUIDv7

- **WHEN** `verId` in the path is not a UUIDv7
- **THEN** the answer is 400 `/problems/invalid-request`, on both calls

#### Scenario: A value that is not valid

- **WHEN** a corrected value is `12,5,3`
- **THEN** the answer is 422 and its `errors` hold the code `invalidValue`

#### Scenario: A mapping that matches no result

- **WHEN** a mapping's name, material and condition match no accepted or entered result of the version
- **THEN** the answer is 422 and its `errors` hold the code `mappingUnknown` at `/mappings/{i}`

#### Scenario: Order of checks

- **WHEN** a request has no antiforgery token and also a malformed body
- **THEN** the answer is 400 `/problems/antiforgery-token`

#### Scenario: Corrected and rejected

- **WHEN** a result id is in `corrections` and in `rejected`
- **THEN** the answer is 422 and its `errors` hold the code `duplicate`

### Requirement: At least one accepted result, and no open unread place

The API SHALL answer 422 with `/problems/invalid-approval` and write nothing when no result is accepted or entered, when an unread place is in neither `entered` nor `dismissed`, or when an accepted result has no `collectedAt`.

#### Scenario: Every result rejected

- **WHEN** `rejected` holds every result and `entered` is empty
- **THEN** the answer is 422 and its `errors` hold the code `noAcceptedResult`

#### Scenario: An open place

- **WHEN** an unread place is in neither `entered` nor `dismissed`
- **THEN** the answer is 422 and its `errors` hold the code `unreadOpen`

### Requirement: Errors are problem details

Errors SHALL be `application/problem+json` as in RFC 9457, with `type`, `title` and `status` (the HTTP status). Both calls SHALL declare 400, 401, 404, 409 (the read only for a version that is not `PendingReview`), 500 and 503. A 500 on the approval MAY have written: a retry with the same `rowVersion` writes once or gets 409 with `versionStatus` `Approved`. The checks SHALL run in this order: 401, 400 antiforgery token, 400 invalid request, 404, 409, 422. A 409 SHALL add `versionStatus` and `rowVersion`, and a 422 SHALL add `errors` with a JSON Pointer and a code. The 503 SHALL declare a `Retry-After` header. Every concrete problem SHALL list its fields and allow no other. A problem SHALL NOT hold a value, a name or any text of a document.

#### Scenario: A conflict

- **WHEN** the API answers 409
- **THEN** the body has `status` 409, `versionStatus` and `rowVersion`

#### Scenario: A problem with an extra field

- **WHEN** a problem body has a field its schema does not list
- **THEN** the tests refuse it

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
