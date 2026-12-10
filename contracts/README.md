# Contracts

The messages between the pipeline's services and the blob formats that one service writes and another reads, as JSON Schema (draft 2020-12). The rules are in the spec [extraction-contracts](../openspec/specs/extraction-contracts/spec.md) and the design of the archived change [add-extraction](../openspec/changes/archive/2026-11-26-add-extraction/design.md); the decisions in [ADR-0005](../docs/adr/0005-asynchronous-import-pipeline.md) and [ADR-0006](../docs/adr/0006-document-lifecycle-and-review.md). The tables the API builds from them are in [docs/data-model.md](../docs/data-model.md).

| Schema | What it describes | Written by | Read by |
|---|---|---|---|
| [messages.v1.schema.json](messages.v1.schema.json) | `CheckRequested` (queue `check`), `ExtractRequested` (queue `extract`), `Blocked`, `Extracted` and `Failed` (queue `status`) | API (upload and sweeper write `CheckRequested`), checker, extractor | checker, extractor, API |
| [manifest.v1.schema.json](manifest.v1.schema.json) | `manifest.json` in a version's ZIP: the page order, `keptRegions` (one list per page: `kind`, fractions, no text) and `originalSha256` | browser | API, checker, extractor |
| [text.v1.schema.json](text.v1.schema.json) | `text/{userId}/{docId}/{verId}.json`: words, fragments, dates, results, and the places of results that could not be read (`unread`, ADR-0018) | extractor | API |

The HTTP contract between the UI and the API is a different kind of file:

| File | What it describes | Used by |
|---|---|---|
| [api.v1.openapi.json](api.v1.openapi.json) | OpenAPI 3.1, paths without the prefix `/api`: sign-in state (`GET /me`), consent, the list and import of documents, the lookup by hash (a `POST`, the hash never in a URL), the approved results, health, and the review (U3) with its approval. Session cookie `__Host-baseline-session`, antiforgery token in `X-Antiforgery-Token` on every `POST`. Errors are RFC 9457 problem details. Each rule of the import, the lookup, the consent and the limits has its own `type`; `401`, `404`, `415`, `500` and `503` use the generic problem. Every `503` carries `Retry-After`. Specs: [review-contract](../openspec/specs/review-contract/spec.md), and `identity`, `import` and `results-list` of the change add-first-import | the UI (zod schemas parse every example), the API |

JSON, not YAML, because the tests need only `jsonschema`. Its examples are `examples/api.v1.*.json`; the tests validate each against its schema in `components.schemas` (the table is in `test_contracts.py`). Field names that mean the same as in `text.v1` have the same definition, and a test keeps them equal. It is a draft until the first release, like the other v1 files.

## Rules

- **Strict schemas, tolerant receivers.** A schema lists every allowed field, so a sender's tests catch a field that should not be there. A receiver reads only the fields it knows.
- **Required means the sender must provide it**, whoever reads it. A field that only a later reader needs is still required.
- **Versions.** `schemaVersion` is `major.minor` ("1.0"). Adding an optional field raises the minor version. Removing any field, renaming it, changing its meaning or adding a required field raises the major version, in a new file (`messages.v2.schema.json`) next to the old one; receivers accept both for one release. A receiver decides on the major version only and dead-letters one it does not know. A blob with an unknown major version is handled the same way: the API dead-letters the `Extracted` message that pointed to it, and refuses such a manifest with 422. v1 is a draft until the first release.
- **No content in messages.** Messages carry identifiers and a reason. Page text and results travel in blobs.
- **Service Bus properties.** The sender sets `subject` to the type, the application properties `docId` and `verId`, and the trace context in `Diagnostic-Id`. `CorrelationId` is not used ([ADR-0015](../docs/adr/0015-internal-user-id-and-log-identifiers.md)).
- **Examples** in [examples/](examples/) are named `{schema}.v{major}.{name}.json`. Every schema has at least one, and services use them in their tests.
- **Checks JSON Schema cannot express** (word ids exist on the right page, a value equals the words it was read from, a unit misread by OCR may only become the one known unit it stands for) are in [text_checks.py](text_checks.py). The extractor runs them before it writes a blob. For a manifest (one `keptRegions` list per page in `order`, regions inside the page) they are in [manifest_checks.py](manifest_checks.py), which returns the `UploadRule` codes of the API. The Python module is the reference for the rules and the contract tests run it on [manifest_cases.json](manifest_cases.json): named manifests with the code a 422 must carry, or none. The .NET API implements the same rules, and its tests (task 7.4 of the change add-first-import) run the same cases.

## Running the tests

```sh
pip install -r contracts/requirements.txt   # CI does this
python3 -m unittest discover -s contracts
```
