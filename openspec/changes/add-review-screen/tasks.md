# Tasks

## 1. Contract (this pull request)

- [x] 1.1 `contracts/api.v1.openapi.json`: the review and approve calls, problem details
- [x] 1.2 Five examples in `contracts/examples/` (`api.v1.*`)
- [x] 1.3 `contracts/test_contracts.py`: the file is valid OpenAPI 3.1, every `$ref` resolves, the examples validate, shared names equal `text.v1`
- [x] 1.4 `contracts/README.md` lists the file
- [x] 1.5 The specs `review-screen` and `review-contract`

## 2. Skeleton

- [ ] 2.1 `web/` with Vite, React and strict TypeScript; scripts `dev`, `build`, `test`, `typecheck`
- [ ] 2.2 Vitest, Testing Library and MSW set up; the mock starts with `npm run dev`
- [ ] 2.3 Locale files in Polish under `web/src/locales`, and a helper that fails a test when a component holds a literal text
- [ ] 2.4 Types and zod schemas of the contract; a test parses every `contracts/examples/api.v1.*` file with them
- [ ] 2.5 CI job for `web/`: install, type check, test, build (actions pinned to a commit SHA)

## 3. Results list

- [ ] 3.1 The review route for one version: name, value, unit, range, flag, and the computed flag when it differs
- [ ] 3.2 The low-confidence mark, with text
- [ ] 3.3 Page number and the box of each result as data (no image)
- [ ] 3.4 Accept and reject a row; the counts of accepted and rejected rows

## 4. Data fetching with the mock

- [ ] 4.1 TanStack Query: `getReview` with loading, error and retry states (401, 404, 503, a network error)
- [ ] 4.2 MSW handlers from the examples, with an in-memory `rowVersion` and the same answers as the contract (200, 409, 422)
- [ ] 4.3 `approve` mutation: one call at a time, a retry after a lost response, the 409 handling of the design

## 5. Correction form

- [ ] 5.1 react-hook-form with zod: value, unit, range and date of a row; decimal comma and dot both accepted
- [ ] 5.2 Unread places: enter a result by hand, or dismiss the place
- [ ] 5.3 The approve button: off with no accepted result, with an open place, with a field in error, or while a call runs
- [ ] 5.4 "Nothing to approve" state when every row is rejected, with the choices to delete or reprocess shown as disabled (U8 and U9 are later)

## 6. Flow tests

- [ ] 6.1 Open, correct one value, reject one row, approve: the request body equals the example shape
- [ ] 6.2 Approve with 409 `Approved`, 409 changed `rowVersion` (form kept), 409 `Superseded`
- [ ] 6.3 Approve with 422: the screen shows the problem and keeps the form
- [ ] 6.4 Loading, error and retry states of the review call
- [ ] 6.5 No second approval: a double click and a retry send one call each, and a success then 409 shows the approved state
- [ ] 6.6 Unread places: approval blocked until entered or dismissed

## 7. After merge

- [ ] 7.1 Update the U3 diagram script for the differences in the design (the `versionStatus` name, unread places), in the change that builds the .NET calls
- [ ] 7.2 Archive the change when the UI part is done
