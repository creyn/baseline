# Data model

The tables in Azure SQL, written by the API only ([ADR-0002](adr/0002-languages-dotnet-python-and-typescript.md)). This is the first version: it covers the import path, from the upload to results waiting for review. The tables of sign-in, consent and the daily limit are at the end. Each later change adds its tables here (fragments, aliases, normalised values, review corrections).

The decisions behind it: identifiers and statuses in [ADR-0006](adr/0006-document-lifecycle-and-review.md), results in [ADR-0007](adr/0007-extraction-with-document-intelligence-and-an-llm.md) and [ADR-0011](adr/0011-lab-parameters-units-and-ranges.md), isolation in [ADR-0010](adr/0010-identity-users-and-consent.md) and [ADR-0015](adr/0015-internal-user-id-and-log-identifiers.md), deletion in [ADR-0012](adr/0012-deletion-and-retention.md). What extraction writes is in the `text` contract ([contracts/](../contracts/README.md)).

## Rules for every table

- **Every table has `UserId`** (`uniqueidentifier`, our own UUIDv7 for the person, never the Entra `oid`; [ADR-0015](adr/0015-internal-user-id-and-log-identifiers.md)) and a Row-Level Security policy on it. `User` is the one exception: its `Id` is the user id, and its policy also lets sign-in find a row by `ExternalId`. Only `Consent.UserId` has a foreign key to `User` (see `Consent`). Background work sets the user from the message before it touches a table.
- **One security policy, `security.UserIsolation`,** has a filter predicate and block predicates (after insert, after update) on every table with `UserId`, and on `User`. A table is visible and writable when its `UserId` (for `User`, its `Id`) equals `SESSION_CONTEXT(N'UserId')`, or the caller is a member of the role `sweeper`. `User` is also visible when `ExternalId` equals `SESSION_CONTEXT(N'ExternalId')`: sign-in sets only that key; consent sets both, so the `User` and `Consent` inserts pass. The user of a scope is set once: changing it after a connection took it throws. The two keys are set read-only by the connection interceptor (`SessionContextInterceptor`) when a connection opens, and nothing else sets them. **A connection with nothing set sees no rows**, the admin's too. A new table with `UserId` joins the policy in the migration that makes it; a test fails when a table of the model is missing from it.
- **The predicates are `SCHEMABINDING`.** A later migration that changes or drops a column a predicate uses must first drop the policy and make it again.
- **A migration that changes data** (not only the schema) runs as the migration job, which sets no user and so sees no rows. It must turn the policy off with `ALTER SECURITY POLICY [security].[UserIsolation] WITH (STATE = OFF)` and back on with `STATE = ON`, inside the migration.
- **The role `api`** may select, insert, update and delete in `dbo` and nothing else: no DDL, and it cannot change the policy. The role `sweeper` has no right on any table; it only executes its stored procedures (see [Sweeper](#sweeper)).
- **Keys are UUIDv7** made by the API (`uniqueidentifier`).
- **Times written by the system** are `datetimeoffset` in UTC. Dates read from a document keep the offset of their zone.
- **Hashes** are `binary(32)` (SHA-256).
- **Deletion cascades** from `Document` to everything below it.
- **Text as printed** is `nvarchar`, because results are in Polish. Its lengths are the `maxLength` values in [contracts/text.v1.schema.json](../contracts/text.v1.schema.json), so a valid blob always fits; a longer text fails extraction with `extract_invalid`.

## Document

One original of one user.

| Column | Type | Notes |
|---|---|---|
| `Id` | uniqueidentifier | PK, `docId` |
| `UserId` | uniqueidentifier | |
| `OriginalSha256` | binary(32) | the hash of the original, or of the sorted hashes of several photos |
| `CreatedAt` | datetimeoffset | |

Unique index on (`UserId`, `OriginalSha256`): the same file imported again returns the existing document.

## Version

One masked upload of a document, or a reprocessed copy of one.

| Column | Type | Notes |
|---|---|---|
| `Id` | uniqueidentifier | PK, `verId` |
| `DocumentId` | uniqueidentifier | FK to `Document` |
| `UserId` | uniqueidentifier | |
| `ZipSha256` | binary(32) | the hash of the uploaded ZIP; null for a reprocessed copy |
| `ReprocessOf` | uniqueidentifier, null | the version whose checked ZIP was copied (U9); no foreign key, because a failed source is deleted ([ADR-0016](adr/0016-retry-replaces-a-failed-version.md)) |
| `Status` | varchar(16) | `Uploaded`, `Blocked`, `PendingReview`, `Approved`, `Archived`, `Superseded`, `Failed`; a CHECK constraint holds the list (`VersionStatus` in [Entities.cs](../services/api/Baseline.Api/Data/Entities.cs)) |
| `FailReason` | varchar(16), null | `integrity`, `check_error`, `extract_invalid`, `extract_error`, `no_results`, `timeout`; a CHECK constraint holds the list (`FailReason` in Entities.cs). A failed version is deleted when the document gets a new version ([ADR-0016](adr/0016-retry-replaces-a-failed-version.md)) |
| `StatusChangedAt` | datetimeoffset | the sweeper reads it |
| `ResendCount` | tinyint | how many times the sweeper sent the first message again (at most 3) |
| `BlockedRegions` | nvarchar(max), null | JSON: page and rectangle, never text (`Blocked`) |
| `DocumentDates` | nvarchar(max), null | JSON: `documentDates` from the `text` blob (label, text, time, zone, kind) |
| `CreatedAt` | datetimeoffset | |
| `RowVersion` | rowversion | optimistic concurrency on review |

Indexes:
- (`DocumentId`, `ZipSha256`), unique, filtered `WHERE ZipSha256 IS NOT NULL AND Status IN ('Uploaded', 'Blocked', 'PendingReview', 'Approved')` ([ADR-0016](adr/0016-retry-replaces-a-failed-version.md)). A retry of the same upload returns the live version made by the first try; the same ZIP after a failure, or after its version was superseded, makes a new version, and the failed version is deleted. A reprocessed copy has no hash, so it never collides with the version it was copied from.
- (`DocumentId`), unique, filtered `WHERE Status = 'Approved'`: at most one approved version per document.
- (`Status`, `StatusChangedAt`): the sweeper's query.

Status changes are forward-only: `UPDATE … SET Status = @new, StatusChangedAt = SYSUTCDATETIME() WHERE Id = @verId AND Status = @expected`.

## Extraction

How a version was extracted ([ADR-0006](adr/0006-document-lifecycle-and-review.md), point 11). A version has at most one extraction, so the key is the version's id. Copied from `extraction` in the `text` blob, and `Unread` from its `unread`. The change that builds the API's review calls adds the state of each unread place and the origin of a result entered by hand ([ADR-0018](adr/0018-unread-results-and-low-confidence-words.md); task 7.2 of the archived [add-review-screen](../openspec/changes/archive/2026-12-08-add-review-screen/tasks.md)).

| Column | Type | Notes |
|---|---|---|
| `VersionId` | uniqueidentifier | PK, FK to `Version` |
| `UserId` | uniqueidentifier | |
| `Model` | varchar(64) | the model deployment |
| `PromptVersion` | varchar(32) | `extract.v1` |
| `DictionaryVersion` | varchar(32), null | null until the dictionary exists |
| `ExtractorVersion` | varchar(32) | |
| `ExtractedAt` | datetimeoffset | |
| `Unread` | nvarchar(max) | JSON: `unread` from the `text` blob, the places of results that could not be read ([ADR-0018](adr/0018-unread-results-and-low-confidence-words.md)); the review asks the user to enter or dismiss each one |

## LabResult

One result of one version, as extracted. Written in the same transaction that sets the version to `PendingReview`.

| Column | Type | Notes |
|---|---|---|
| `Id` | uniqueidentifier | PK |
| `VersionId` | uniqueidentifier | FK to `Version` |
| `UserId` | uniqueidentifier | |
| `Ordinal` | int | the order in the `text` blob; unique with `VersionId` |
| `PrintedName` | nvarchar(200) | the name as printed: "Tyreotropina (TSH) III generacji" |
| `ParameterCode` | varchar(64), null | the parameter this result measures (TSH, WBC), from the dictionary ([ADR-0011](adr/0011-lab-parameters-units-and-ranges.md)); set when the user confirms it on review, null before. Trends group by it, or by the printed name until it is mapped (ADR-0011) |
| `Value` | nvarchar(100) | as printed: "18", "<1,0", "nie wykryto" |
| `Unit` | nvarchar(50), null | as printed, without a footnote marker; a unit misread by OCR is corrected to the one known unit it stands for ([text_checks.py](../contracts/text_checks.py)), and the words keep the reading. A unit a laboratory really prints in such a form ("ug/dl", "ml/min/1.73m2") is also stored as the known unit; the words keep what was printed |
| `RangeText` | nvarchar(2000), null | as printed, every line and band |
| `RangeLow` | nvarchar(50), null | as printed |
| `RangeHigh` | nvarchar(50), null | as printed |
| `RangeKind` | varchar(8) | `interval`, `lt`, `gt`, `text`, `none`; a CHECK constraint holds the list (`RangeKind` in Entities.cs), a test keeps it equal to the `range.kind` enum of `text.v1` |
| `LabFlag` | char(1), null | `H` or `L`, mapped by code from `LabFlagPrinted`; a CHECK constraint holds the list (`LabFlag` in Entities.cs), a test keeps it equal to the `flag` enum of `text.v1` |
| `LabFlagPrinted` | nvarchar(10), null | the laboratory's marker as printed: "H", "↑", "*" |
| `Icd9` | nvarchar(10), null | as printed |
| `Material` | nvarchar(100), null | |
| `Condition` | nvarchar(100), null | as printed: "na czczo", "po 2 h" |
| `Method` | nvarchar(400), null | |
| `Analyser` | nvarchar(200), null | |
| `SuggestedParameter` | nvarchar(64), null | the model's proposal for `ParameterCode`; empty until the dictionary exists |
| `CollectedAt` | datetimeoffset, null | the date the trend uses, `collectedAt` from the `text` blob (the rule is in [the design](../openspec/changes/archive/2026-11-26-add-extraction/design.md)); required before approval, corrected on review |
| `CollectedHasTime` | bit | false: a date without a printed time, stored at midnight |
| `LowConfidence` | bit | an OCR word of the value or unit is below the confidence threshold; the review marks the result for checking ([ADR-0018](adr/0018-unread-results-and-low-confidence-words.md)) |
| `Dates` | nvarchar(max) | JSON: the result's own labelled dates from the `text` blob |
| `PageSha256` | binary(32) | |
| `Source` | nvarchar(max) | JSON: the word ids and boxes of the name, value, unit and range, for highlighting |

Trend queries join `Version` and read only `Status = 'Approved'` (G4). Indexes: (`UserId`, `ParameterCode`, `CollectedAt`) for mapped results, and (`UserId`, `PrintedName`, `CollectedAt`) filtered `WHERE ParameterCode IS NULL` for results not mapped yet, which trend by printed name ([ADR-0011](adr/0011-lab-parameters-units-and-ranges.md)). Dates other than `CollectedAt` are JSON, not tables: their number and labels differ between laboratories, nothing queries them, and they are shown as printed.

The review removes rejected rows and applies corrections at approval (U3). Numbers, normalised values and computed flags are added by the changes for review and normalisation ([ADR-0011](adr/0011-lab-parameters-units-and-ranges.md)). They are derived, so they can be recomputed.

## User

One person who gave consent. Made by the API when the consent is given, with the `User` and `Consent` rows in one transaction ([ADR-0015](adr/0015-internal-user-id-and-log-identifiers.md)).

| Column | Type | Notes |
|---|---|---|
| `Id` | uniqueidentifier | PK, `userId`: our own UUIDv7, used by every other table, blob path, message and log entry |
| `ExternalId` | varchar(128) | the Entra `oid`; the only column in this table that holds it (the deletion marker holds it too, ADR-0015 point 2). Length: a starting value |
| `Issuer` | varchar(256) | the sign-in issuer of the `oid`. Length: a starting value |
| `CreatedAt` | datetimeoffset | |

Unique index on `ExternalId`: sign-in reads the user by it once, then everything uses `userId`. It also stops two consents of one person at once: the second insert violates the index, and the losing request reads the winner's row and goes on, as the upload does for `Document`. The deletion change adds the user's status (`Deleting`) and the deletion marker ([ADR-0012](adr/0012-deletion-and-retention.md), point 3).

## Consent

The consent of a user to one version of the consent text.

| Column | Type | Notes |
|---|---|---|
| `UserId` | uniqueidentifier | PK with `TextVersion` |
| `TextVersion` | varchar(32) | the version of the text in the UI's locale files. Length: a starting value |
| `GivenAt` | datetimeoffset | |

The key (`UserId`, `TextVersion`) makes consent given twice one row. `UserId` is a foreign key to `User`, with cascade: deleting a user deletes the consents. It is the only `UserId` with a foreign key to `User`.

## DailyUsage

The imports of a user on one UTC day, for the daily limit ([ADR-0013](adr/0013-application-security-baseline.md)).

| Column | Type | Notes |
|---|---|---|
| `UserId` | uniqueidentifier | PK with `Day` |
| `Day` | date | the UTC day |
| `Imports` | int | the imports counted that day |

The first import of a day makes the row with `MERGE … WITH (HOLDLOCK)`, so two first imports cannot collide. Later imports run `UPDATE … WHERE Imports < @limit`; zero rows changed means the limit is reached.

## Sweeper

The only code that works across users ([ADR-0010](adr/0010-identity-users-and-consent.md), point 6; [ADR-0005](adr/0005-asynchronous-import-pipeline.md), point 7). Its database user is a member of the role `sweeper`, which has **no right on any table**. It may only execute the procedures of the schema `sweeper`, which is owned by `dbo`, so ownership chaining lets them reach the tables. Row-Level Security lets the role through, and only through them. **The roles `api` and `sweeper` never share a user:** an API identity in both would see every user on every request. The script that makes a database user (`DatabaseUsers.CreateSql`) stops when the user is already a member of the other role, and the API refuses to start when `IS_MEMBER('sweeper')` is 1 on its own connection. The procedures take the thresholds as arguments: the age and the number of resends live in the code that calls them, not in SQL.

| Procedure | What it does |
|---|---|
| `sweeper.StuckVersions @OlderThan` | `Id`, `DocumentId`, `UserId` and `ResendCount` of the versions `Uploaded` since before `@OlderThan`. Nothing else: no results, no hashes |
| `sweeper.MarkResent @VersionId, @ResendCount` | Forward-only: adds 1 to `ResendCount` and sets `StatusChangedAt` where the version is `Uploaded` and its count is still `@ResendCount`. Returns the rows changed (`Changed`): 0 means another sweep was first. The API marks first and sends after. A crash between the two uses up one resend: after the last one, the version times out although that message was never sent. Accepted |
| `sweeper.TimeOut @VersionId, @MaxResends, @OlderThan` | Sets `Failed` with the reason `timeout` where the version is `Uploaded`, `ResendCount` has reached `@MaxResends` and `StatusChangedAt` is before `@OlderThan`, so the last resend has waited its time too. Returns the rows changed |

The deletion procedures come with U8 and U10.

## Life of the rows

- **Create:** the upload inserts `Document` (or finds it) and `Version`. `Extracted` inserts the `Extraction` and `LabResult` rows, stores the document dates on the version and sets `PendingReview`, in one transaction, after the API has read the `text` blob.
- **Retry:** `Extracted` delivered twice: the second update changes zero rows, the transaction rolls back, the message is completed.
- **Change:** only the review changes results; only forward-only updates change statuses.
- **Delete:** deleting a document deletes its versions, extractions and results by cascade, then its blobs ([ADR-0012](adr/0012-deletion-and-retention.md)). A new version deletes the document's `Failed` versions, then their blobs ([ADR-0016](adr/0016-retry-replaces-a-failed-version.md)); nothing cascades from that, because `Extraction` and `LabResult` rows are written only with `PendingReview`.
- **User and Consent, create:** giving consent inserts `User` and `Consent` in one transaction, with the `userId` made before. **Retry:** the same consent again, or two at once, violates the unique `ExternalId` or the key of `Consent`; the request reads the existing rows and answers as the first did. **Delete:** deleting a user deletes its consents by cascade; the rest of an account's deletion is the saga of [ADR-0012](adr/0012-deletion-and-retention.md), point 3, with the user's status and the deletion marker, which the deletion change adds.
- **DailyUsage, create:** the first import of a UTC day makes the row. **Retry:** the same first import twice at once finds the row made by the other. **Change:** only the conditional `UPDATE … WHERE Imports < @limit`. **Delete:** rows of a past day are not read again; deleting an account removes them in the deletion saga.
