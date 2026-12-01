# extraction

## Purpose

The extractor turns the masked pages of a checked version into results in the `text` blob, and evals measure how well it does it on the synthetic documents.

## Requirements

### Requirement: Extraction with the layout and an LLM in batches

The extractor SHALL send all pages of a version to Document Intelligence `prebuilt-layout` in one call, as one image-only PDF built in memory, and SHALL send the words to the LLM in batches of at most 5 pages, using structured output.

#### Scenario: Seven pages

- **WHEN** a version has seven pages
- **THEN** Document Intelligence is called once, and the LLM is called for pages 1–5 and 6–7

### Requirement: Every value is read from the page

For the name, the value, the unit and the range of every result, the LLM MUST return the ids of the words it read them from. The extractor MUST reject a result whose text does not equal those words, after removing spaces and a trailing footnote marker, with these rules:

- A unit read with OCR misreadings (including a decimal comma read as a point) that can stand for only one known unit is accepted as that unit; the words keep the reading.
- When a name or a range does not equal its listed words, the extractor looks for the text on the page from the first listed word, and may skip only marks (an accreditation mark, a procedure code) and words in another column. The text is never changed.
- A value printed together with its unit in one word ("18ng/ml") must be the whole number at the start of that word.
- A range with more than one band MUST have kind `text` and no bounds.
- A range MUST NOT hold the method or analyser line printed under it (any form of "metoda" or "analizator").

The retry gets the problems without page text. When the retry is worse than the first answer (a problem outside one result, or fewer verified results), the first answer is kept.

#### Scenario: A value the model did not read

- **WHEN** the model returns the value "18" with word ids whose text is "16"
- **THEN** the batch is invalid and is sent once more with the error

#### Scenario: A unit with a footnote marker

- **WHEN** the page prints "ng/ml*" and the model returns the unit "ng/ml"
- **THEN** the check passes

#### Scenario: A unit misread by OCR

- **WHEN** OCR reads "tys/ul" and the model returns the unit "tys/µl"
- **THEN** the check passes

#### Scenario: A decimal comma read as a point

- **WHEN** OCR reads the unit "ml/min/1.73m2" and the model returns it as read
- **THEN** the check passes and the unit is stored as the known "ml/min/1,73m2"; the words keep the reading

#### Scenario: The method line glued to a range

- **WHEN** the model returns the range "<190 metoda spektrofotometryczna"
- **THEN** the result is invalid and the retry names the method line

#### Scenario: A worse retry

- **WHEN** the retry verifies fewer results than the first answer
- **THEN** the first answer is kept, with its unread places

#### Scenario: One result still invalid

- **WHEN** one result of a batch is invalid after the retry and the others pass
- **THEN** the others are kept, and the invalid one is written to `unread` with its page, a box and the failed fields, never its text (ADR-0018)

#### Scenario: Nothing verified

- **WHEN** after the retry the model refused, a document date or a fragment is invalid, a result names a page outside its batch, or no result of the version passes
- **THEN** the extractor sends `Failed` with the reason `extract_invalid`

#### Scenario: A word OCR is unsure of

- **WHEN** a word of a result's value or unit has an OCR confidence below 0.6
- **THEN** the result has `lowConfidence` true

### Requirement: Dates get their zone from code

The extractor SHALL convert each local date and time from the model into a time with an offset, in `Europe/Warsaw` by default, using the offset in force on that day. A date without a time MUST be stored at midnight with `hasTime` false. Code SHALL set each result's `collectedAt` from the labelled dates in this order of kind: `collected`, `received`, `registered`, `performed`, `released`; within a kind the result's own dates before the document's, and the earliest first. Without such a date it SHALL be null.

#### Scenario: Winter time

- **WHEN** a result was collected on "2026-01-15 07:50"
- **THEN** the stored time is `2026-01-15T07:50:00+01:00`

#### Scenario: The hour repeated in autumn

- **WHEN** a printed time falls in the hour repeated when clocks go back
- **THEN** the earlier offset (+02:00) is used

#### Scenario: The date for the trend

- **WHEN** a result has no dates of its own and the document has "Data rejestracji" and "Data/godz. pobrania"
- **THEN** its `collectedAt` is the collection date

#### Scenario: Only a date of performing

- **WHEN** the only dates are "Data wykonania" and "Data wydruku"
- **THEN** `collectedAt` is the date of performing, never the printed date

### Requirement: No results means not a lab result

When every batch is valid and none has a result, the extractor SHALL send `Failed` with the reason `no_results`.

#### Scenario: A page with text but no results

- **WHEN** the pages hold only a letter
- **THEN** the version fails with `no_results`, and no `text` blob is written

### Requirement: Idempotent and retried

The extractor MUST NOT call an AI service for a version whose `text` blob exists. It SHALL write the blob only if it does not exist. A transient error SHALL abandon the message while its delivery count is below 5; on the fifth delivery the extractor SHALL send `Failed` with the reason `extract_error`.

#### Scenario: A message delivered twice

- **WHEN** `ExtractRequested` arrives for a version that already has its `text` blob
- **THEN** the extractor sends `Extracted` without calling Document Intelligence or the LLM

#### Scenario: Two runs at once

- **WHEN** two runs of the same version both try to write the blob
- **THEN** one write succeeds, the other keeps the stored blob, and both send `Extracted`

#### Scenario: The service is down

- **WHEN** Document Intelligence answers 503 on deliveries 1 to 4
- **THEN** each delivery abandons the message, and the fifth sends `Failed` with `extract_error`

#### Scenario: The version was deleted

- **WHEN** the clean ZIP no longer exists
- **THEN** the extractor completes the message without sending a status and logs the version id

### Requirement: Nothing from the document in logs

Logs and telemetry of the extractor MUST carry `userId`, `docId`, `verId` and the trace context, and otherwise only counts, token use and durations, never words, values or prompts.

#### Scenario: An invalid answer

- **WHEN** a batch fails validation
- **THEN** the log names the field and the rule that failed, never the value

### Requirement: Evals on the synthetic documents

Evals SHALL run the extractor's core on every synthetic document and compare the results with the truth from `evals/synthetic/describe.py`. Over the results the extractor verified and returned, values and units MUST be 100% correct, and names, ranges and flags as printed at least 95%; below either target the run fails. A wrong value or unit with `lowConfidence` counts as flagged, not wrong; unread, not returned and flagged results are reported (ADR-0018). The run also fails when a document does not end in a `text` blob, or when fewer than 90% of the expected results are read and verified. The evals MUST include a document with a result block that crosses a batch boundary.

#### Scenario: Offline run on a pull request

- **WHEN** a pull request runs CI
- **THEN** evals run with the layout taken from the generated text PDFs and a fake LLM that answers from the truth, and every metric is 100%

#### Scenario: Live run

- **WHEN** a pull request not opened by Dependabot changes the extractor, its contracts or the evals, or it is Monday, or a person starts it with workflow_dispatch, and the Azure variables are set
- **THEN** evals run against Document Intelligence and gpt-5.4 mini on every form of every document, and the job summary shows each metric per document and form

#### Scenario: Dependabot pull request

- **WHEN** a pull request opened by Dependabot changes the extractor, its contracts or the evals, whoever pushes to it or re-runs it
- **THEN** the live run is skipped with a notice, and a person starts it by hand on the branch before the merge (ADR-0021)

#### Scenario: No Azure yet

- **WHEN** the Azure variables are not set
- **THEN** the live run is skipped with a notice, and CI stays green
