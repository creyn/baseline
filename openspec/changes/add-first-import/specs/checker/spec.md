## ADDED Requirements

### Requirement: Every page is checked before any AI service

The checker SHALL receive `CheckRequested`, read the version's ZIP from `incoming` and check every page before the ZIP can reach `clean`. Its identity MUST have no role on Document Intelligence or Azure OpenAI ([ADR-0003](../../../../../docs/adr/0003-masking-in-the-browser-and-a-second-check.md), point 7).

#### Scenario: A clean document

- **WHEN** every page passes both checks
- **THEN** the ZIP is copied to `clean`, the `incoming` ZIP is deleted, and `ExtractRequested` is sent

#### Scenario: The checker's identity calls an AI service

- **WHEN** the checker's identity calls Document Intelligence
- **THEN** the call is refused

### Requirement: The shape check

The checker SHALL refuse, by the PNG header and before decoding, a page over 25 megapixels, not 8-bit grayscale or RGB, or with any chunk other than `IHDR`, `IDAT` and `IEND`, as `Failed (integrity)`. It SHALL decode each page as the extractor does (8-bit RGB). Outside the kept regions of the manifest, every pixel SHALL be white background or part of a solid mask box. Any other ink SHALL block the document. Test images SHALL be drawn by the tests at run time.

#### Scenario: A signature outside the table

- **WHEN** a page has dark strokes outside every kept region that are not a solid box
- **THEN** the document is blocked with that page and the rectangle around the strokes

### Requirement: The OCR check

The checker SHALL run Tesseract with Polish data in memory and apply the zone rules by the kind of each kept region: in a `date` region only a date field; in a `table` region no valid PESEL, no number of 7 or more digits and no line naming a person. The rules SHALL be tested on the same fixtures as the browser's rules. Words that lie entirely on a mask box SHALL be ignored.

#### Scenario: A PESEL in the table

- **WHEN** a kept table region holds a valid PESEL
- **THEN** the document is blocked

#### Scenario: The same fixture in both languages

- **WHEN** a fixture is blocked by the TypeScript rules
- **THEN** it is blocked by the Python rules, and a test fails if they differ

### Requirement: Blocked leaves no pages

A blocked document SHALL have its `incoming` ZIP deleted and SHALL send `Blocked` with the page number, the rectangle and the code of the rule for each region, never text. Logs SHALL hold the verdict, the rule that fired and a count, never the text read.

#### Scenario: Logs of a blocked document

- **WHEN** a document is blocked by a PESEL
- **THEN** the log names the rule and the page, and no digit of the number

### Requirement: Idempotent and retried

The checker SHALL resume from what is stored: with the `incoming` ZIP gone and the clean ZIP present it SHALL send `ExtractRequested` again; with both gone it SHALL complete the message and do nothing. A ZIP that does not match its manifest SHALL have its `incoming` ZIP deleted and end in `Failed (integrity)`. An error on the fifth delivery SHALL send `Failed (check_error)`. The lock SHALL be renewed while a document is checked.

#### Scenario: A crash after the copy

- **WHEN** the checker stops after it copied the ZIP to `clean` and deleted the `incoming` ZIP, and before it sent `ExtractRequested`
- **THEN** the next delivery sends `ExtractRequested` without checking again

#### Scenario: A crash before the delete

- **WHEN** the checker stops after the copy and before it deleted the `incoming` ZIP
- **THEN** the next delivery checks again, overwrites the same clean ZIP, deletes `incoming` and sends `ExtractRequested`
