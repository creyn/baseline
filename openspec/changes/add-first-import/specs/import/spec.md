## ADDED Requirements

### Requirement: Masking in the browser

The UI SHALL render each page of a PDF at 200 DPI (a photo as it is, scaled down to at most 25 megapixels), run OCR and apply the zone rules of [ADR-0003](../../../../../docs/adr/0003-masking-in-the-browser-and-a-second-check.md) in a Web Worker, composing each page from a white page, the kept words and dark boxes. The original file MUST NOT leave the device. The masking libraries and the OCR data SHALL be served from our domain.

#### Scenario: A name in the header

- **WHEN** a page has the patient's name above the results table
- **THEN** the masked page shows a box in its place and the name is in no part of the upload

#### Scenario: A PESEL inside the table

- **WHEN** a valid PESEL stands in a line of the results table
- **THEN** it is masked, and the leak check blocks the page if it can still be read

#### Scenario: A word on a mask box

- **WHEN** the leak check reads a word that lies entirely on a mask box
- **THEN** the word is ignored and does not block the page

### Requirement: The user approves the masked pages

Before anything is sent, the UI SHALL show every masked page. The user SHALL either send them all or give up. Giving up SHALL send nothing.

#### Scenario: Giving up

- **WHEN** the user gives up after seeing the masked pages
- **THEN** no call is made to the API and nothing of the document stays in the browser's storage

### Requirement: One ZIP per version

The UI SHALL send one ZIP, every entry stored without compression, with `manifest.json` and one `pages/{sha256}.png` per page, the hash computed after the user approved the page. Each page SHALL be an 8-bit grayscale or RGB PNG with only the chunks `IHDR`, `IDAT` and `IEND`, encoded by the UI from the canvas pixels. The manifest SHALL carry the page order, the kept regions of each page with their kind (`table` or `date`) as fractions of the page, and the hash of the original.

#### Scenario: Page hashes

- **WHEN** the API recomputes the hash of each page
- **THEN** each equals its file name and its entry in `order`

### Requirement: The API checks the upload before it reads it

`POST /api/documents` SHALL refuse a body that is not `application/zip` with 415, and a body over 50 MB with 413. It SHALL refuse with 422, before it decodes any image: a compressed entry, more than 200 pages, a file that is not a known name, a PNG over 25 megapixels, not 8-bit grayscale or RGB, or with any chunk other than `IHDR`, `IDAT` and `IEND`, a page whose hash differs from its name, a manifest that does not validate or whose regions name no page of `order`. A 422 SHALL name the rule by its code and carry no content, and nothing SHALL be stored. The codes are `notAZip`, `compressedEntry`, `tooManyPages`, `unknownFile`, `notAPng`, `pageTooLarge`, `pageNotPlain`, `pageHasExtraChunk`, `pageHashMismatch`, `manifestInvalid`, `manifestVersionUnknown` and `regionUnknownPage`; a new code SHALL be added here and to the contract before the API answers it. These limits are starting values in configuration.

#### Scenario: A huge PNG

- **WHEN** a page declares 10,000 by 10,000 pixels in its header
- **THEN** the answer is 422 and the image is never decoded

#### Scenario: A page with transparency

- **WHEN** a page is a PNG with an alpha channel, a palette or a `tRNS` chunk
- **THEN** the answer is 422, because content under transparent pixels would pass the checker and reach the extractor

#### Scenario: A deflated entry

- **WHEN** the ZIP holds a compressed entry
- **THEN** the answer is 422 and the entry is never inflated

#### Scenario: A page that changed

- **WHEN** a page's bytes do not match its hash
- **THEN** the answer is 422 and nothing is stored

### Requirement: Versions follow the lifecycle

An accepted upload SHALL find or create the `Document` by the user and the hash of the original (on a conflict with a parallel first import, use the row that won), and then, in one transaction that locks the document: return 200 with the live version that has the same ZIP hash; refuse with 409 when a version is `Uploaded`; or create a version `Uploaded`, delete the document's `Failed` versions and set older `Blocked` and `PendingReview` versions to `Superseded` ([ADR-0006](../../../../../docs/adr/0006-document-lifecycle-and-review.md), [ADR-0016](../../../../../docs/adr/0016-retry-replaces-a-failed-version.md)). The ZIP SHALL be in `incoming` before the transaction, and `CheckRequested` SHALL be sent after the commit, followed by the deletion of the blobs of the deleted versions in `incoming`, `clean` and `text`. A new version SHALL be answered with 202 and `docId`, `verId` and the status. A blob written for a request that made no version SHALL be deleted.

#### Scenario: The same upload twice

- **WHEN** the response is lost and the browser sends the same ZIP again
- **THEN** the answer is 200 with the version made by the first try, and no second version exists

#### Scenario: Two first imports at once

- **WHEN** two different ZIPs of a document that is not stored yet arrive at the same time
- **THEN** one `Document` exists, one request gets 202 and the other 409

#### Scenario: Two uploads at once

- **WHEN** two different ZIPs of the same document arrive at the same time
- **THEN** one gets 202 and the other 409

#### Scenario: After a failure

- **WHEN** the newest version is `Failed (integrity)` and the same ZIP is sent again
- **THEN** a new version is made and the failed one is deleted, with its blobs

### Requirement: A daily limit of imports

The API SHALL count new versions per user and UTC day in SQL, in the transaction that creates the version, with a conditional update, so that parallel uploads cannot pass the limit together. Above the limit (10, a starting value) it SHALL answer 429 with a plain explanation, and the transaction SHALL roll back, including a `Document` row it inserted. An upload answered with an existing version SHALL NOT count.

#### Scenario: The eleventh import

- **WHEN** a user sends an eleventh new version on one day
- **THEN** the answer is 429 and nothing is stored

### Requirement: A document already imported

Before masking, the UI SHALL send the hash of the original in the body of `POST /api/documents/lookup`. The hash MUST NOT appear in any URL, because it is a fingerprint of a document. The API SHALL answer 200 with `{ "document": … }`: the user's document of that hash as the same item as in `GET /api/documents`, or `null`. A missing or malformed hash (not 64 lowercase hex characters) SHALL be 422 `/problems/invalid-lookup`; a body that is not JSON or has an unknown field is 400, as for every call. A known document SHALL be shown as already imported, with its newest version, and SHALL NOT be masked again unless the user chooses to.

#### Scenario: The same PDF again

- **WHEN** the user picks a file whose hash belongs to one of their documents
- **THEN** the UI shows that document and its status before any masking

#### Scenario: A file not imported yet

- **WHEN** the hash belongs to none of the user's documents, or only to another user's
- **THEN** the answer is 200 with `document: null`, the same in both cases

#### Scenario: The hash stays out of URLs

- **WHEN** the UI looks up a file
- **THEN** no request URL holds the hash, and the request carries the antiforgery token

#### Scenario: A malformed hash

- **WHEN** the body has no `originalSha256`, or one that is not 64 lowercase hex characters
- **THEN** the answer is 422 `/problems/invalid-lookup` and nothing is read

### Requirement: The list of documents and their status

`GET /api/documents` SHALL list the user's documents with the status of the newest version, its `verId`, the time of its last change, `failReason` for `Failed` and the regions for `Blocked`. The UI SHALL show "processing" for `Uploaded` and poll while any version is `Uploaded`, and SHALL link a `PendingReview` version to its review.

#### Scenario: Extraction finishes

- **WHEN** the newest version moves from `Uploaded` to `PendingReview`
- **THEN** the list shows it within one polling interval, with a link to the review, and stops polling

#### Scenario: Blocked

- **WHEN** a version is `Blocked`
- **THEN** the list shows the page and rectangle of each region, with no text

### Requirement: Status events from the pipeline

The API SHALL receive `status` and set the user from each message before it touches SQL. `Blocked` and `Failed` SHALL be forward-only updates from `Uploaded`; `Failed` SHALL log `VersionFailed` with the ids and the reason. `Extracted` SHALL read the `text` blob first, then in one transaction update the version from `Uploaded` to `PendingReview` with its document dates and insert its `Extraction` and `LabResult` rows. A change of zero rows, or a missing `text` blob, SHALL complete the message without writing. A paused database SHALL be retried within the delivery, renewing the lock, for a configured time; then, or on any other error, the message SHALL be abandoned, so it is delivered again and dead-lettered after the queue's limit.

#### Scenario: Extracted twice

- **WHEN** the same `Extracted` arrives twice
- **THEN** the second changes nothing, and the message is completed

#### Scenario: The database is paused

- **WHEN** SQL is resuming from a pause while `Extracted` is applied
- **THEN** the handler waits within the delivery and applies it once SQL answers, and nothing is half written

#### Scenario: A blob of an unknown major version

- **WHEN** the `text` blob has `schemaVersion` "2.0"
- **THEN** the message goes to the dead-letter queue and the version stays `Uploaded`

### Requirement: Stuck versions end

The sweeper SHALL run when the API starts and every 5 minutes while it is awake. It SHALL find versions `Uploaded` for more than 10 minutes, send their first message again up to 3 times, and then set `Failed (timeout)` and log `VersionFailed` ([ADR-0005](../../../../../docs/adr/0005-asynchronous-import-pipeline.md), point 7). It SHALL use only its own database role. Once a day it SHALL log `CertificateExpiring` when the sign-in certificate expires within 30 days.

#### Scenario: A lost CheckRequested

- **WHEN** the API stopped after its commit and before it sent `CheckRequested`
- **THEN** the sweeper sends it within 15 minutes while the API is awake

#### Scenario: The daily wake-up

- **WHEN** the cron rule starts the API after a quiet day
- **THEN** the sweeper runs at once, before the API scales to zero again

#### Scenario: The sweeper reads results

- **WHEN** a test makes the sweeper's role select from `LabResult`
- **THEN** SQL refuses it
