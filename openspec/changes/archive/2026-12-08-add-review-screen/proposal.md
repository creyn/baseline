# Proposal

## Why

Every extracted value is reviewed before it is used ([ADR-0006](../../../../docs/adr/0006-document-lifecycle-and-review.md)), so the review screen (U3) is the part of the product a person uses most after each import. The owner decided that this UI comes before the sign-in and the upload (U1), so the API is built to a contract that the UI has already used.

The screen needs an HTTP contract between the UI and the .NET API. Writing it first, with examples that tests check, lets the UI run against a mock now and the API implement the same contract later.

## What Changes

- **Contract:** [contracts/api.v1.openapi.json](../../../../contracts/api.v1.openapi.json), OpenAPI 3.1, with two calls: read the version under review (`GET …/review`) and approve it (`POST …/approve`). Errors are RFC 9457 problem details. Seven examples in `contracts/examples/` and a test that they validate against the schemas in the file. [contracts/README.md](../../../../contracts/README.md) lists it.
- **Specs:** two new capabilities, `review-screen` (what the user sees and can do) and `review-contract` (what the API promises).
- **UI (later tasks of this change):** `web/`, React, TypeScript and Vite: a skeleton, the results of one version, the unread places, the correction form, approval, and flow tests, all against a mock API (MSW).

## Capabilities

### New Capabilities

- `review-screen`: show the results of one version, accept, reject and correct them, enter or dismiss unread places, approve.
- `review-contract`: the two calls, their errors and their examples.

### Modified Capabilities

None. `extraction-contracts` is not changed: the contract reuses the field names of `text.v1` and adds no field to it.

## Scope

In scope: the UI on a mock API only, and the contract.

Out of scope:

- Sign-in and the session ([ADR-0010](../../../../docs/adr/0010-identity-users-and-consent.md)): the mock accepts every call, and the contract only names the cookie.
- SQL, the .NET implementation of the two calls, and the status consumer.
- Upload, masking and the document list (U1, U2).
- The page image and the highlighting of words on it: they need the pages ZIP and the words call ([sequence U3](../../../../docs/sequences/README.md)), which are a later change. The review shows the page and the box of each result as data, without the image.
- Deployment: the build output served by the API ([ADR-0002](../../../../docs/adr/0002-languages-dotnet-python-and-typescript.md)) and any CI job for `web/` beyond tests and the type check.
- Choosing a parameter from the dictionary (`mappings`, `suggestion`): the contract carries both and the UI shows the suggestion, but the dictionary ([ADR-0011](../../../../docs/adr/0011-lab-parameters-units-and-ranges.md)) is a later change.

## Impact

- No architecture decision changes. The contract follows ADR-0006 (point 6, `rowVersion` and 409; point 5, one accepted result), ADR-0010 (the session cookie only), ADR-0015 (identifiers) and ADR-0018 (unread places, low confidence). Where the sequence diagram and an ADR or RFC 9457 disagree, the [design](design.md) lists it.
- The API contract does not concern the extractor, so the path filters of the live evals and of Deploy leave out `contracts/api.*` and its examples. Other files under `contracts/` still start both.
- G3 and G4 are met by the API later: another user's version is a 404, and approval is the only way to `Approved`. The UI never decides either.
