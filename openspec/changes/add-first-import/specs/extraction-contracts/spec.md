## MODIFIED Requirements

### Requirement: Messages of the extraction path

The contracts SHALL define `CheckRequested` (queue `check`), `ExtractRequested` (queue `extract`), and `Blocked`, `Extracted` and `Failed` (queue `status`). `Blocked` MUST carry `regions`, each with `page` (the position in `order`, from 1), `x`, `y`, `w`, `h` as fractions of the page, and `rule`, the code of the rule that fired (`ink`, `not_a_date`, `pesel`, `long_number` or `person_line`; a new code is added here before the checker sends it), and nothing else about the page. `Failed` MUST carry a `reason`: one of `integrity`, `check_error`, `extract_invalid`, `extract_error`, `no_results`.

#### Scenario: An unknown reason

- **WHEN** a `Failed` message has the reason `timeout`
- **THEN** it does not validate, because `timeout` is set by the API's sweeper and is never sent

#### Scenario: Text in a region

- **WHEN** a `Blocked` region has a field with the text that was read
- **THEN** it does not validate

### Requirement: The minimal ZIP manifest

A ZIP SHALL contain `manifest.json` with `schemaVersion`, `order` (the page hashes in page order), `keptRegions` (one list per page in the order of `order`, each region with `kind` `table` or `date` and `x`, `y`, `w`, `h` as fractions of the page, without text) and `originalSha256`, and one `pages/{sha256}.png` per hash. This is the first release of `manifest.v1`, so the new fields are required in v1.

#### Scenario: Page order

- **WHEN** the extractor reads a ZIP with three pages
- **THEN** it processes them in the order of `order`, not in the order of the files in the ZIP

#### Scenario: Kept regions that do not match the pages

- **WHEN** `keptRegions` has more or fewer lists than `order` has pages
- **THEN** the contract tests' checks refuse it, and the API refuses the upload with 422
