## ADDED Requirements

### Requirement: Only approved results

`GET /api/results` SHALL return the results of the user's `Approved` versions only, newest `collectedAt` first, with the printed name, value, unit, range text, the laboratory's flag, the computed flag, `collectedAt` and `docId` (G4).

#### Scenario: A version under review

- **WHEN** a user has one version `PendingReview` and one `Approved`
- **THEN** the list holds only the results of the approved one

#### Scenario: A new version approved

- **WHEN** a document's second version is approved and the first becomes `Archived`
- **THEN** the list holds the results of the second version only, never both

### Requirement: The list in the UI

The UI SHALL show the approved results in one table with the same fields, the date in the user's local time, and the flags as text, not only as colour. All texts SHALL come from the locale files.

#### Scenario: No results yet

- **WHEN** the user has no approved version
- **THEN** the page says so and links to the import
