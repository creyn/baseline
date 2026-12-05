# Design

## Context

Decisions: [ADR-0006](../../../docs/adr/0006-document-lifecycle-and-review.md) (review, `rowVersion`, 409, one accepted result), [ADR-0018](../../../docs/adr/0018-unread-results-and-low-confidence-words.md) (unread places, low confidence), [ADR-0002](../../../docs/adr/0002-languages-dotnet-python-and-typescript.md) (React, TypeScript, Vite, Polish locale files), [ADR-0010](../../../docs/adr/0010-identity-users-and-consent.md) (session cookie, one domain), [ADR-0015](../../../docs/adr/0015-internal-user-id-and-log-identifiers.md) (UUIDv7 identifiers, no oid). The calls come from the U3 sequence ([steps.js](../../../tools/diagrams/steps.js), `review`). Target: the screen opens in under 2 s ([use cases](../../../docs/use-cases.md)).

## Goals and non-goals

- Goal: a screen the family can use on fictional data, and a contract the API implements without guessing.
- Goal: every rule of the review (one accepted result, unread places resolved, 409) is tested without Azure.
- Non-goals: the page image, the dictionary, sign-in (see the proposal).

## Decisions

### The contract

| Call | Answer |
|---|---|
| `GET /documents/{docId}/versions/{verId}/review` | 200 `ReviewResponse`; 409 when the version is not `PendingReview` |
| `POST /documents/{docId}/versions/{verId}/approve` | 200 `ApproveResponse`; 409 changed; 422 not valid |

Both: 401 without a session, 404 for a missing version or one that is not the user's (the same answer, G3), 503 when a service is down.

- **The review response** has `docId`, `verId`, `status`, `rowVersion`, `pages[]`, `results[]` and `unread[]`. A result has the `text.v1` fields (`name`, `value`, `unit`, `range`, `flagPrinted`, `flag`, `material`, `condition`, `collectedAt`, `collectedHasTime`, `lowConfidence`) and the fields the API adds: `id`, `page`, `pageSha`, `bbox`, `computedFlag` and `suggestion`. A test keeps the shared definitions equal to `text.v1`.
- **The approval request** has `rowVersion`, `corrections[]` (by result id; a field that is absent stays), `rejected[]` (result ids), `entered[]` (a result typed at an unread place), `dismissed[]` (ordinals of unread places) and `mappings[]`. Results that are not rejected are accepted. The request is one document, as in the sequence: nothing is saved before approval, so a closed browser loses the corrections (the sequence says so).
- **Values travel as text**, as printed or as typed, up to the length of their column. The decimal comma or dot is not converted in the UI: numbers and normalised values are made in .NET ([ADR-0011](../../../docs/adr/0011-lab-parameters-units-and-ranges.md)), and `text.v1` keeps values as printed.
- **`rowVersion` is opaque**: the client sends back what it was shown. The pattern in the schema is the base64 of an 8-byte `rowversion`.
- **Problem types:** `/problems/version-changed` (409) with `versionStatus` and `rowVersion`, and `/problems/invalid-approval` (422) with `errors[]` of a JSON Pointer and a code (`noAcceptedResult`, `unreadOpen`, `unreadUnknown`, `resultUnknown`, `collectedAtMissing`, `invalidValue`, `duplicate`). A problem never holds content of a document.
- **The cookie** is declared as a security scheme with a placeholder name. The sign-in change names it.
- **YAML or JSON.** The file is JSON, because the contracts test needs only `jsonschema` and PyYAML is not in `contracts/requirements.txt`. Moving to YAML is a later, mechanical change.

### Where the diagram, the ADRs and RFC 9457 differ

The diagram is not changed. These are the differences the contract settles, to be put right in the next change to the diagram.

1. **`status` in the 409.** The diagram shows `409 { status, rowVersion }`, where `status` is the version's status. In RFC 9457 `status` is the HTTP status. The contract names the version's status `versionStatus`.
2. **Unread places.** The diagram (written before ADR-0018) has no unread places. The contract adds `unread[]` to the review and `entered[]` and `dismissed[]` to the approval.
3. **State of an unread place.** [data-model.md](../../../docs/data-model.md) says the review change adds a stored state for each place (open, entered, dismissed). The sequence stores nothing before approval, so the two agree: the state lives in the form until approval, the approval carries the outcome (`entered[]`, `dismissed[]`), and the API stores it in the approval transaction.
4. **Names.** The diagram says `bbox` and `pageSha`; `text.v1` says `box` and the page `sha256`. The contract keeps the diagram's `bbox` and `pageSha` for the fields it adds, and `text.v1` names for everything copied from it.
5. **`collectedAt`.** A result can have none (`text.v1`), and the data model requires it before approval. The form asks for it, and the API answers 422 `collectedAtMissing` if it is still absent.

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
- **After a 409** the UI reloads the review and, when the version is still `PendingReview` with a new `rowVersion`, keeps the form and shows a message; when `versionStatus` is `Approved` it shows the approved state; when it is `Superseded`, it says a newer version replaced this one.
- **No double approval.** The button is off while the call runs. A retry after a lost response gets 409 with `Approved`, and the UI shows that as done, not as an error.
- **No token and no personal data in the browser.** The UI calls the API with the cookie only (`credentials: 'same-origin'`). It stores nothing in `localStorage`. No value, name or page leaves the page except to the API.
- **Accessibility:** the low-confidence mark and a flag difference have text, not colour alone.

## Risks and trade-offs

- A mock can drift from the API. The examples are tested against the contract, the UI tests parse them, and the .NET API later tests its answers against the same examples.
- Without the page image the user cannot yet compare a value with its page. The screen is usable for trying the flow, not for approving real results. The image and the words call come with the next change.
- Corrections are not saved before approval (the sequence). A long review lost to a closed browser is accepted for now; saving a draft would be its own decision.

## Open questions

- The name of the session cookie (the sign-in change).
- Whether `GET …/review` should return 409 or 200 for a version that is already `Approved`. The contract returns 409 with `versionStatus`, so the UI has one path for "not waiting for review".
- Whether `mappings` stays in the approval request until the dictionary exists. It is required and may be empty.
