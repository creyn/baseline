# Contracts

The messages between the pipeline's services and the blob formats that one service writes and another reads, as JSON Schema (draft 2020-12). The rules are in the spec [extraction-contracts](../openspec/specs/extraction-contracts/spec.md) and the design of the archived change [add-extraction](../openspec/changes/archive/2026-11-26-add-extraction/design.md); the decisions in [ADR-0005](../docs/adr/0005-asynchronous-import-pipeline.md) and [ADR-0006](../docs/adr/0006-document-lifecycle-and-review.md). The tables the API builds from them are in [docs/data-model.md](../docs/data-model.md).

| Schema | What it describes | Written by | Read by |
|---|---|---|---|
| [messages.v1.schema.json](messages.v1.schema.json) | `ExtractRequested` (queue `extract`), `Extracted` and `Failed` (queue `status`) | checker, extractor, API (sweeper, U9) | extractor, API |
| [manifest.v1.schema.json](manifest.v1.schema.json) | `manifest.json` in a version's ZIP: the page order (minimal) | browser | checker, extractor |
| [text.v1.schema.json](text.v1.schema.json) | `text/{userId}/{docId}/{verId}.json`: words, fragments, dates, results, and the places of results that could not be read (`unread`, ADR-0018) | extractor | API |

The HTTP contract between the UI and the API is a different kind of file:

| File | What it describes | Used by |
|---|---|---|
| [api.v1.openapi.json](api.v1.openapi.json) | OpenAPI 3.1: the calls of the review screen (U3), read the version under review and approve it. Errors are RFC 9457 problem details. Spec: [review-contract](../openspec/changes/add-review-screen/specs/review-contract/spec.md) | the UI (against a mock), the API |

JSON, not YAML, because the tests need only `jsonschema`. Its examples are `examples/api.v1.*.json`; the tests validate each against its schema in `components.schemas` (the table is in `test_contracts.py`). Field names that mean the same as in `text.v1` have the same definition, and a test keeps them equal. It is a draft until the first release, like the other v1 files.

## Rules

- **Strict schemas, tolerant receivers.** A schema lists every allowed field, so a sender's tests catch a field that should not be there. A receiver reads only the fields it knows.
- **Required means the sender must provide it**, whoever reads it. A field that only a later reader needs is still required.
- **Versions.** `schemaVersion` is `major.minor` ("1.0"). Adding an optional field raises the minor version. Removing any field, renaming it, changing its meaning or adding a required field raises the major version, in a new file (`messages.v2.schema.json`) next to the old one; receivers accept both for one release. A receiver decides on the major version only and dead-letters one it does not know. A blob with an unknown major version is handled the same way: the API dead-letters the `Extracted` message that pointed to it, and refuses such a manifest with 422. v1 is a draft until the first release.
- **No content in messages.** Messages carry identifiers and a reason. Page text and results travel in blobs.
- **Service Bus properties.** The sender sets `subject` to the type, the application properties `docId` and `verId`, and the trace context in `Diagnostic-Id`. `CorrelationId` is not used ([ADR-0015](../docs/adr/0015-internal-user-id-and-log-identifiers.md)).
- **Examples** in [examples/](examples/) are named `{schema}.v{major}.{name}.json`. Every schema has at least one, and services use them in their tests.
- **Checks JSON Schema cannot express** (word ids exist on the right page, a value equals the words it was read from, a unit misread by OCR may only become the one known unit it stands for) are in [text_checks.py](text_checks.py). The extractor runs them before it writes a blob.

## Running the tests

```sh
pip install -r contracts/requirements.txt   # CI does this
python3 -m unittest discover -s contracts
```
