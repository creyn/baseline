# Tasks

## 1. Contract (this pull request)

- [x] 1.1 `contracts/api.v1.openapi.json`: the review and approve calls, problem details
- [x] 1.2 Seven examples in `contracts/examples/` (`api.v1.*`)
- [x] 1.3 `contracts/test_contracts.py`: the file is valid OpenAPI 3.1, every `$ref` resolves, the examples validate, shared names equal `text.v1`
- [x] 1.4 `contracts/README.md` lists the file
- [x] 1.5 The specs `review-screen` and `review-contract`

## 2. Skeleton

- [x] 2.1 `web/` with Vite, React and strict TypeScript; scripts `dev`, `build`, `test`, `typecheck`
- [x] 2.2 Vitest, Testing Library and MSW set up; the mock starts with `npm run dev`
- [x] 2.3 Locale files in Polish under `web/src/locales`, and a test that fails when a component holds a literal text
- [x] 2.4 Types and zod schemas of the contract; a test parses every `contracts/examples/api.v1.*` file with them
- [x] 2.5 CI job for `web/`: install, type check, test, build (actions pinned to a commit SHA)

## 3. Results list

- [x] 3.1 The review page for one version: name, value, unit, range, flag, and the computed flag when it differs
- [x] 3.2 The low-confidence mark, with text
- [x] 3.3 Page number and the box of each result as data (no image)
- [x] 3.4 Accept and reject a row; the counts of accepted and rejected rows

## 4. Data fetching with the mock

- [x] 4.1 The route (`docId` and `verId` from the URL) and TanStack Query: `getReview` with loading, error and retry states (401, 404, 503, a network error)
- [x] 4.2 MSW handlers from the examples, with an in-memory `rowVersion` and the same answers as the contract (200, 409, 422)
- [x] 4.3 `approve` mutation: one call at a time, the antiforgery header, one automatic retry after a 500 or 503, a retry after a lost response, the 409 handling of the screen spec
- [x] 4.4 Retry of failed calls (one rule, starting values): the review call after a 500 or 503 at most 2 times (3 tries in all); the approval once, automatically, after a 500 or 503; both honour `Retry-After`; then a message with a retry button. The review call is done; the approval comes with 4.3
- [x] 4.5 The mock answers 400 for a missing antiforgery token or a malformed request, and 500 on demand

## 5. Correction form

- [x] 5.1 react-hook-form with zod: value, unit, range and date of a row; decimal comma and dot both accepted
- [x] 5.2 Unread places: enter a result by hand, or dismiss the place
- [x] 5.3 The approve button: off with no accepted result, with an open place, with a field in error, while a call runs, or when a later read failed with a 409 other than `PendingReview` (the page stays mounted then)
- [x] 5.4 "Nothing to approve" state when every row is rejected, with the choices to delete or reprocess shown as disabled (U8 and U9 are later)

## 6. Flow tests

- [x] 6.1 Open, correct one row, reject one row, approve: the request body equals the example shape
- [x] 6.2 Approve with 409 `Approved`, 409 changed `rowVersion` (form kept), 409 `Superseded`
- [x] 6.3 Approve with 422: the screen shows the problem and keeps the form
- [x] 6.4 Loading, error and retry states of the review call
- [x] 6.5 No second approval: a double click and a retry send one call each, and a success then 409 shows the approved state
- [x] 6.6 Unread places: approval blocked until entered or dismissed
- [x] 6.7 A 409 of every `versionStatus`, on the read and on the approval, as in the screen spec
- [x] 6.8 A 500 on the approval: one automatic retry, then the message with a retry button; a 400 for the antiforgery token shows its own message

## 7. After merge

Tasks 7.1 to 7.3 and 8.1 stay open in this archive, the only archive with open tasks. They belong to later changes: 7.1 and 7.2 to the change that builds the API's review calls, 7.3 to the sign-in, 8.1 to the document page. Each of those changes copies its tasks into its own `tasks.md`; `docs/data-model.md` points here for 7.2.

- [ ] 7.1 Update the approve line of the U3 diagram script (`tools/diagrams/steps.js`) in the change that builds the .NET calls: add the `/api` prefix on both paths; add `entered[]` and `dismissed[]`, `condition` in a correction, the antiforgery header, and in the 409 answer `versionStatus` instead of `status`; the GET answers 409 for a version that is not `PendingReview`; add the unread places to the read; add 400, 422 and 500; the read always returns `computedFlag` (the diagram computes it only when none is printed); the approval answer is `{ docId, verId, status }`; show the order of checks (401, 400, 404, 409, 422)
- [ ] 7.2 Update `docs/data-model.md` in the same change:
  - the state of each unread place (open, entered, dismissed), kept by the approval transaction (ADR-0018);
  - the origin of a result entered by hand (`Source` is the unread box);
  - the page number of a result in `LabResult.Source` (the contract's `page` and `bbox` read it);
  - nothing else is needed by the read: every other field of the review response is a column or code
- [ ] 7.3 Name the antiforgery header and say where the UI gets the token (ADR-0013 does not), and the session cookie, in the sign-in change
- [x] 7.4 Archive the change when the UI part is done (2026-12-08; the requirements are now in `openspec/specs/review-screen` and `openspec/specs/review-contract`)

## 8. Later changes

- [ ] 8.1 The way back to the list or to the document (offered for 404, Blocked, Failed, Superseded and Archived) waits for the document page
