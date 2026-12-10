## ADDED Requirements

### Requirement: Only approved results

`GET /api/results` SHALL return the results of the user's `Approved` versions only, newest `collectedAt` first, with the printed name, value, unit, range text, the laboratory's flag, the computed flag, `collectedAt` with the offset it was stored with, `collectedHasTime` and `docId` (G4).

#### Scenario: A version under review

- **WHEN** a user has one version `PendingReview` and one `Approved`
- **THEN** the list holds only the results of the approved one

#### Scenario: A new version approved

- **WHEN** a document's second version is approved and the first becomes `Archived`
- **THEN** the list holds the results of the second version only, never both

### Requirement: The list in the UI

The UI SHALL show the approved results in one table with the same fields, the date as printed, and the flags as text, not only as colour. All texts SHALL come from the locale files.

"As printed" means the day, and the time only when `collectedHasTime` is true, as the instant carries them in the laboratory's zone, without converting to the browser's zone. The review screen shows the date the same way (spec `review-screen`).

#### Scenario: No results yet

- **WHEN** the user has no approved version
- **THEN** the page says so and links to the import

#### Scenario: A user in another time zone

- **WHEN** a result has `collectedAt` 2026-04-10T07:25:00+02:00 with a time, and the browser is in UTC
- **THEN** the list shows 2026-04-10 07:25, as the review screen does

#### Scenario: A date without a time

- **WHEN** a result has `collectedHasTime` false
- **THEN** the list shows only the day
