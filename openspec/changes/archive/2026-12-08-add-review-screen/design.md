# Design

## Context

Decisions: [ADR-0006](../../../../docs/adr/0006-document-lifecycle-and-review.md) (review, `rowVersion`, 409, one accepted result), [ADR-0018](../../../../docs/adr/0018-unread-results-and-low-confidence-words.md) (unread places, low confidence), [ADR-0002](../../../../docs/adr/0002-languages-dotnet-python-and-typescript.md) (React, TypeScript, Vite, Polish locale files), [ADR-0010](../../../../docs/adr/0010-identity-users-and-consent.md) (session cookie, one domain), [ADR-0015](../../../../docs/adr/0015-internal-user-id-and-log-identifiers.md) (UUIDv7 identifiers, no oid). The calls come from the U3 sequence ([steps.js](../../../../tools/diagrams/steps.js), `review`). Target: the screen opens in under 2 s ([use cases](../../../../docs/use-cases.md)).

## Goals and non-goals

- Goal: a screen the family can use on fictional data, and a contract the API implements without guessing.
- Goal: every rule of the review (one accepted result, unread places resolved, 409) is tested without Azure.
- Non-goals: the page image, the dictionary, sign-in (see the proposal).

## Decisions

### The contract

- **The API lives under `/api`** (`servers` in the contract; the paths below stay as they are). The UI's paths, such as `/documents/{docId}/versions/{verId}/review`, are on the same domain, so without the prefix a reload of the page would get JSON.

| Call | Answer |
|---|---|
| `GET /documents/{docId}/versions/{verId}/review` | 200 `ReviewResponse`; 400 a path id is not a UUIDv7; 409 when the version is not `PendingReview` |
| `POST /documents/{docId}/versions/{verId}/approve` | 200 `ApproveResponse`; 400 malformed or no antiforgery token; 409 changed; 422 a rule is broken |

Both: 401 without a session, 404 for a missing version or one that is not the user's (the same answer, G3), 500 for an error in the API, 503 when a service is down (with `Retry-After` when known). A 400, 401, 404, 409, 422 and 503 wrote nothing. A 500 on the approval may or may not have written: a retry with the same `rowVersion` settles it (it writes once, or gets 409 `Approved`).
- **Order of checks:** 401 (no session), then 400 for the antiforgery token, then 400 for an invalid request, then 404 (also another user's version), then 409 (the version is not `PendingReview`, or the `rowVersion` differs), then 422 (the rules of the review).
- **`results` is never empty.** A version with no verified result ends `Failed` and never reaches review ([ADR-0018](../../../../docs/adr/0018-unread-results-and-low-confidence-words.md), point 3), so `results` has at least one item.

- **The review response** has `docId`, `verId`, `status`, `rowVersion`, `results[]` and `unread[]`. A result has the `text.v1` fields (`name`, `value`, `unit`, `range`, `flagPrinted`, `flag`, `material`, `condition`, `collectedAt`, `collectedHasTime`, `lowConfidence`) and the fields the API adds: `id`, `page`, `pageSha`, `bbox`, `computedFlag` and `suggestion`. A test keeps the shared definitions (also the box, the flag and the date) equal to `text.v1`.
- **The read uses SQL only** (sequence U3), never the text blob. Every field has a source in [data-model.md](../../../../docs/data-model.md):

  | Field | Source |
  |---|---|
  | `docId`, `verId`, `status`, `rowVersion` | `Version` |
  | `results[].id`, `name`, `value`, `unit`, `range`, `flagPrinted`, `flag`, `material`, `condition`, `collectedAt`, `collectedHasTime`, `lowConfidence` | `LabResult` columns |
  | `results[].pageSha` | `LabResult.PageSha256` |
  | `results[].bbox`, `results[].page` | `LabResult.Source` (the boxes; the page is a data-model change, see below), joined into one box by code |
  | `computedFlag`, `suggestion` | code, from the value, the range and the alias table (ADR-0011) |
  | `unread[].ordinal`, `page`, `bbox`, `fields` | `Extraction.Unread` (the position in the array is the ordinal) |

  There is no `pages[]` and no page hash on an unread place: the page image is out of scope. Data-model changes this needs are in tasks 7.2.
- **The approval request** has `rowVersion`, `corrections[]` (by result id; a field that is absent stays), `rejected[]` (result ids), `entered[]` (a result typed at an unread place), `dismissed[]` (ordinals of unread places) and `mappings[]`. Results that are not rejected are accepted. The request is one document, as in the sequence: nothing is saved before approval, so a closed browser loses the corrections (the sequence says so). It needs the antiforgery token in a header.
- **Antiforgery** ([ADR-0013](../../../../docs/adr/0013-application-security-baseline.md), points 1 and 7): the POST needs the token in the header `X-Antiforgery-Token`. Without it, or with a wrong one, the answer is 400 `/problems/antiforgery-token`. ADR-0013 names neither the header nor where the UI gets the token, so both are placeholders, to check. The mock accepts any non-empty token and refuses a missing one.
- **400 or 422.** A request that is malformed (fails the schema, has an unknown field or no `rowVersion`, a path id that is not a UUIDv7) is 400 `/problems/invalid-request`. A request that is well formed but breaks a rule of the review is 422 `/problems/invalid-approval`, including a value text that is not a valid value (`invalidValue`). 400 is checked first.
- **Condition.** `Correction.condition` is the measurement condition the user chose for one result (fasting, after a load). `Mapping.condition` is the condition as printed, part of the alias key with the printed name and the material ([ADR-0011](../../../../docs/adr/0011-lab-parameters-units-and-ranges.md)). A mapping applies to every accepted result and every entered result of this version whose name, material and printed condition equal the mapping's (for an entered result, the `material` and `condition` it was entered with, both optional), and to no other. A correction of a result's condition does not change the key it is matched by.
- **Values travel as text**, as printed or as typed, up to the length of their column. The decimal comma or dot is not converted in the UI: numbers and normalised values are made in .NET ([ADR-0011](../../../../docs/adr/0011-lab-parameters-units-and-ranges.md)), and `text.v1` keeps values as printed.
- **`rowVersion` is opaque**: the client sends back what it was shown. The pattern in the schema is the base64 of an 8-byte `rowversion`.
- **Problem types:** `/problems/invalid-request` (400), `/problems/antiforgery-token` (400), `/problems/version-changed` (409) with `versionStatus` and `rowVersion`, and `/problems/invalid-approval` (422) with `errors[]`. Every concrete problem is strict: it lists its fields and allows no other, and a test refuses an extra field. A problem never holds content of a document.
- **The 422 codes.** Each error has a code and a JSON Pointer into the request body:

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
- **Retry (one rule, starting values).** `Retry-After` is declared on 503. The UI retries the GET after a 500 or 503 at most 2 times (3 tries in all). It retries the approval once, automatically, after a 500 or 503. Both honour `Retry-After` when it is given, up to 30 seconds (`MAX_RETRY_AFTER_MS`, a starting value). Then a message with a retry button appears; after a longer `Retry-After` it appears at once, without waiting. Approval is idempotent through `rowVersion`: a retry after a 500, a 503 or a lost response either writes once or gets 409 `Approved`.
- **The mock** follows the same table of codes and the same order of checks.
- **The cookie** is declared as a security scheme with a placeholder name. The sign-in change names it.
- **YAML or JSON.** The file is JSON, because the contracts test needs only `jsonschema` and PyYAML is not in `contracts/requirements.txt`. Moving to YAML is a later, mechanical change.

### Where the diagram, the ADRs and RFC 9457 differ

The diagram is not changed. These are the differences the contract settles, to be put right in the next change to the diagram.

1. **`status` in the 409.** The diagram shows `409 { status, rowVersion }`, where `status` is the version's status. In RFC 9457 `status` is the HTTP status. The contract names the version's status `versionStatus`.
2. **Unread places.** The diagram (written before ADR-0018) has no unread places. The contract adds `unread[]` to the review and `entered[]` and `dismissed[]` to the approval.
3. **State of an unread place.** [data-model.md](../../../../docs/data-model.md) says the review change adds a stored state for each place (open, entered, dismissed). The sequence stores nothing before approval, so the two agree: the state lives in the form until approval, the approval carries the outcome (`entered[]`, `dismissed[]`), and the API stores it in the approval transaction.
4. **Names.** The diagram says `bbox` and `pageSha`; `text.v1` says `box` and the page `sha256`. The contract keeps the diagram's `bbox` and `pageSha` for the fields it adds, and `text.v1` names for everything copied from it.
5. **`collectedAt`.** A result can have none (`text.v1`), and the data model requires it before approval. The form asks for it, and the API answers 422 `collectedAtMissing` if it is still absent.
6. **The read of a version that is not `PendingReview`.** The diagram's GET filters on `status = PendingReview`, so another status finds no row. The contract answers 409 with `versionStatus` instead, so the UI can say what happened to the version.
7. **The computed flag.** The diagram computes the flag only when the laboratory printed none. The contract always returns `computedFlag`, so the UI can compare it with the printed `flag`.
8. **The approval answer.** The diagram shows `200 { status: Approved }`. The contract adds `docId` and `verId`.
9. **The page and the box of a result.** The data model has `LabResult.Source` with the boxes and `PageSha256`, but does not say that the page number is stored. The contract needs it: tasks 7.2.

### The UI

| Concern | Choice | Why |
|---|---|---|
| Build | Vite, React, TypeScript (strict) | ADR-0002 |
| Server state | TanStack Query | loading, error, retry and refetch come with it; a 409 is one `invalidate` away from showing the current state |
| Form | react-hook-form with zod | the zod schema is the one place for the value rules, and the form keeps its state when the review is reloaded after a 409 |
| Mock | MSW (service worker in the browser, node in tests) | the UI calls real URLs, so the same code runs against the API later |
| Tests | Vitest and Testing Library | run without a browser or Azure |
| Texts | Polish, in locale files under `web/src/locales` | ADR-0002, point 4; code, comments and test names are English |

- **Types come from the contract.** The TypeScript types and the zod schemas for the responses are written next to the OpenAPI file's names. A test loads the examples from `contracts/examples` and parses them with the zod schemas, so the UI and the contract cannot drift apart unseen.
- **The mock** serves the review example, keeps the `rowVersion` in memory, and answers like the API: 409 for a second approval or a stale `rowVersion`, 422 when no result is accepted or a place is open. Tests change its state to make each case. It also has handlers for 401, 404 and 503, and a delay, so the loading state is visible.
- **The form** holds one entry per result (accepted, rejected, edited fields) and one per unread place (open, entered, dismissed). The approve button is off until at least one result is accepted or entered and no place is open. The same rules are in the API, so a bypassed button gets 422.
- **A value accepts a decimal comma or dot** (`12,5` and `12.5`), with an optional `<` or `>` and the printed words ("nie wykryto"). A value with other text mixed into digits is refused with a message. The text is sent as typed.
- **Only what the user changed is checked.** A field of an accepted row that still holds what was extracted is not validated, so a printed value the rule would refuse (a titre such as `1:160`) does not block the approval of a row that was not touched. The range counts as one field: when any of its three texts (as printed, lower and upper limit) changes, all three are checked. The date is always checked, because the approval needs one (in the original or typed). A result entered at an unread place has all its fields checked.
- **The date field** accepts `RRRR-MM-DD` and `DD.MM.RRRR`, each with an optional time `GG:MM`, and sends an instant. A corrected date keeps the UTC offset of the result's original `collectedAt`. A result entered at an unread place, and a result that had no date, take the offset of the document: the first result of the version that has a `collectedAt`. The browser's offset is used only when no result has one. The contract carries an instant and no zone name, so a date moved across a clock change keeps the original offset and can be an hour off in real time (a known edge).
- **After a 409** the UI acts on `versionStatus`, on the read and on the approval alike. The table is in the screen spec (requirement "A 409 shows the current state").
- **No double approval.** The button is off while the call runs. A retry after a lost response, a 500 or a 503 gets 409 with `Approved` when the first try had succeeded, and the UI shows that as done, not as an error. After a 500 on the approval the UI tries once more by itself, then shows a message with a retry button.
- **No access token and no personal data in the browser.** The UI calls the API with the cookie and, on the POST, the antiforgery header (`credentials: 'same-origin'`). It stores nothing in `localStorage`. No value, name or page leaves the page except to the API.
- **Accessibility:** the low-confidence mark and a flag difference have text, not colour alone.

## Risks and trade-offs

- A mock can drift from the API. The examples are tested against the contract, the UI tests parse them, and the .NET API later tests its answers against the same examples.
- Without the page image the user cannot yet compare a value with its page. The screen is usable for trying the flow, not for approving real results. The image and the words call come with the next change.
- Corrections are not saved before approval (the sequence). A long review lost to a closed browser is accepted for now; saving a draft would be its own decision.

## Open questions

- The name of the session cookie (the sign-in change).
- Whether `GET …/review` should return 409 or 200 for a version that is already `Approved`. The contract returns 409 with `versionStatus`, so the UI has one path for "not waiting for review".
- A user without current consent ([ADR-0010](../../../../docs/adr/0010-identity-users-and-consent.md), point 8): what the API answers to both calls, and what the UI shows. For the sign-in change.
- Whether `mappings` stays in the approval request until the dictionary exists. It is required and may be empty.
- Titres such as `1:160` (a value that is neither a number nor a printed word). A titre that was extracted and left untouched passes, because untouched fields are not checked. A titre that the user types is still refused by the shared value rule (`web/src/api/value.ts`). Not decided.
