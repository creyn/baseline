// The zod schemas of the API contract, in one place. Each one has the name of the schema in
// contracts/api.v1.openapi.json. The TypeScript types are inferred from them (z.infer), so a
// schema and its type cannot differ.
//
// Two variants of every schema, made by the same code:
// - `strict` (the named exports): an object refuses a field the schema does not list, as
//   "additionalProperties: false" does. For the contract test and the mock API, which must
//   notice every drift from the contract.
// - `runtime`: an object ignores a field it does not know. For parsing real answers in the UI,
//   so that a new optional field of the API does not break a screen that works.
//
// Each name is a value (a schema that parses data) and a type (what a parse returns).
import { z } from 'zod';

function createSchemas(strict: boolean) {
  const object = (strict ? z.strictObject : z.object) as typeof z.object;

  const Uuidv7 = z
    .string()
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

  const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);

  // A time with an offset (as in text.v1).
  const Instant = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/);

  // A system time in UTC (offset Z or +00:00), not a time read from a document.
  const UtcInstant = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|\+00:00)$/);

  // Opaque: the UI sends back exactly what it was shown (ADR-0006, point 6).
  const RowVersion = z.string().regex(/^[A-Za-z0-9+/]{11}=$/);

  // Fractions of the page from the top left.
  const Box = object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    w: z.number().min(0).max(1),
    h: z.number().min(0).max(1),
  });

  const Range = object({
    text: z.string().max(2000).nullable(),
    low: z.string().max(50).nullable(),
    high: z.string().max(50).nullable(),
    kind: z.enum(['interval', 'lt', 'gt', 'text', 'none']),
  });

  const Flag = z.enum(['H', 'L']).nullable();

  const VersionStatus = z.enum([
    'Uploaded',
    'Blocked',
    'PendingReview',
    'Approved',
    'Archived',
    'Superseded',
    'Failed',
  ]);

  const Suggestion = object({
    parameter: z.string().min(1).max(64),
    source: z.enum(['alias', 'icd9', 'similarName', 'model']),
  });

  const ReviewResult = object({
    id: Uuidv7,
    page: z.int().min(1),
    pageSha: Sha256,
    bbox: Box,
    name: z.string().min(1).max(200),
    value: z.string().min(1).max(100),
    unit: z.string().max(50).nullable(),
    range: Range,
    flagPrinted: z.string().max(10).nullable(),
    // The laboratory's flag.
    flag: Flag,
    // Computed by code from the value and the range (ADR-0011).
    computedFlag: Flag,
    material: z.string().max(100).nullable(),
    condition: z.string().max(100).nullable(),
    collectedAt: Instant.nullable(),
    collectedHasTime: z.boolean(),
    lowConfidence: z.boolean(),
    suggestion: Suggestion.nullable(),
  });

  // A place where a result could not be read (ADR-0018).
  const UnreadPlace = object({
    ordinal: z.int().min(0),
    page: z.int().min(1),
    bbox: Box.nullable(),
    fields: z.array(z.enum(['name', 'value', 'unit', 'range', 'other'])).min(1),
  });

  const ReviewResponse = object({
    docId: Uuidv7,
    verId: Uuidv7,
    status: z.literal('PendingReview'),
    rowVersion: RowVersion,
    results: z.array(ReviewResult).min(1),
    unread: z.array(UnreadPlace),
  });

  const Correction = object({
    resultId: Uuidv7,
    value: z.string().min(1).max(100).optional(),
    unit: z.string().max(50).nullable().optional(),
    range: Range.optional(),
    condition: z.string().max(100).nullable().optional(),
    collectedAt: Instant.optional(),
    collectedHasTime: z.boolean().optional(),
  });

  // A result the user typed at an unread place (ADR-0018).
  const EnteredResult = object({
    unreadOrdinal: z.int().min(0),
    name: z.string().min(1).max(200),
    value: z.string().min(1).max(100),
    unit: z.string().max(50).nullable(),
    material: z.string().max(100).nullable().optional(),
    condition: z.string().max(100).nullable().optional(),
    range: Range,
    collectedAt: Instant,
    collectedHasTime: z.boolean(),
  });

  const Mapping = object({
    name: z.string().min(1).max(200),
    material: z.string().max(100).nullable(),
    condition: z.string().max(100).nullable(),
    parameter: z.string().min(1).max(64),
  });

  const ApproveRequest = object({
    rowVersion: RowVersion,
    corrections: z.array(Correction),
    rejected: z.array(Uuidv7),
    entered: z.array(EnteredResult),
    dismissed: z.array(z.int().min(0)),
    mappings: z.array(Mapping),
  });

  const ApproveResponse = object({
    docId: Uuidv7,
    verId: Uuidv7,
    status: z.literal('Approved'),
  });

  // Problem details (RFC 9457). `status` is the HTTP status.
  // A problem never holds document content.
  const Problem = object({
    type: z.string(),
    title: z.string().min(1),
    status: z.int().min(400).max(599),
    detail: z.string().optional(),
    instance: z.string().optional(),
  });

  const InvalidRequestProblem = object({
    type: z.literal('/problems/invalid-request'),
    title: z.string().min(1),
    status: z.literal(400),
    detail: z.string().optional(),
    instance: z.string().optional(),
    errors: z
      .array(object({ pointer: z.string(), code: z.literal('malformed') }))
      .optional(),
  });

  const AntiforgeryProblem = object({
    type: z.literal('/problems/antiforgery-token'),
    title: z.string().min(1),
    status: z.literal(400),
    detail: z.string().optional(),
    instance: z.string().optional(),
  });

  // 409. `versionStatus` is the version's status; `status` is the HTTP status (409).
  const VersionChangedProblem = object({
    type: z.literal('/problems/version-changed'),
    title: z.string().min(1),
    status: z.literal(409),
    detail: z.string().optional(),
    instance: z.string().optional(),
    versionStatus: VersionStatus,
    rowVersion: RowVersion,
  });

  const ApprovalErrorCode = z.enum([
    'noAcceptedResult',
    'unreadOpen',
    'unreadUnknown',
    'resultUnknown',
    'mappingUnknown',
    'collectedAtMissing',
    'invalidValue',
    'duplicate',
  ]);

  const InvalidApprovalProblem = object({
    type: z.literal('/problems/invalid-approval'),
    title: z.string().min(1),
    status: z.literal(422),
    detail: z.string().optional(),
    instance: z.string().optional(),
    // A JSON Pointer into the request body, and a code.
    errors: z.array(object({ pointer: z.string(), code: ApprovalErrorCode })).min(1),
  });

  // The problems of the first import. Each has its own type and fixes its HTTP status.
  const problemOf = <T extends string, S extends number>(type: T, status: S) =>
    object({
      type: z.literal(type),
      title: z.string().min(1),
      status: z.literal(status),
      detail: z.string().optional(),
      instance: z.string().optional(),
    });

  const ConsentRequiredProblem = problemOf('/problems/consent-required', 403);
  const PayloadTooLargeProblem = problemOf('/problems/payload-too-large', 413);
  const InvalidLookupProblem = problemOf('/problems/invalid-lookup', 422);
  const InvalidConsentProblem = problemOf('/problems/invalid-consent', 422);
  const DailyLimitProblem = problemOf('/problems/daily-limit', 429);

  // 409. The version in progress.
  const VersionInProgressProblem = problemOf('/problems/version-in-progress', 409).extend({
    docId: Uuidv7,
    verId: Uuidv7,
  });

  // The rule an upload broke: a name, never content.
  const UploadRule = z.enum([
    'notAZip',
    'compressedEntry',
    'tooManyPages',
    'unknownFile',
    'notAPng',
    'pageTooLarge',
    'pageNotPlain',
    'pageHasExtraChunk',
    'pageHashMismatch',
    'manifestInvalid',
    'manifestVersionUnknown',
    'regionUnknownPage',
  ]);

  const InvalidUploadProblem = problemOf('/problems/invalid-upload', 422).extend({
    rule: UploadRule,
  });

  // Without a session: no token, and no consent to ask for.
  const MeResponse = object({
    signedIn: z.boolean(),
    consentRequired: z.boolean(),
    antiforgeryToken: z.string().min(1).nullable(),
  }).superRefine((me, ctx) => {
    if (me.signedIn && me.antiforgeryToken === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['antiforgeryToken'],
        message: 'a session has a token',
      });
    }
    if (!me.signedIn && (me.antiforgeryToken !== null || me.consentRequired)) {
      ctx.addIssue({
        code: 'custom',
        path: ['signedIn'],
        message: 'no session, no token',
      });
    }
  });

  const TextVersion = z.string().min(1).max(32);

  const ConsentRequest = object({ textVersion: TextVersion });

  const ConsentResponse = object({
    textVersion: TextVersion,
    givenAt: Instant,
  });

  const FailReason = z.enum([
    'integrity',
    'check_error',
    'extract_invalid',
    'extract_error',
    'no_results',
    'timeout',
  ]);

  // A place the check blocked: the page in order (from 1), fractions of the page, the rule.
  const BlockedRegion = object({
    page: z.int().min(1),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    w: z.number().min(0).max(1),
    h: z.number().min(0).max(1),
    rule: z.enum(['ink', 'not_a_date', 'pesel', 'long_number', 'person_line']),
  });

  // failReason only when Failed, regions only when Blocked.
  const DocumentItem = object({
    docId: Uuidv7,
    verId: Uuidv7,
    status: VersionStatus,
    changedAt: UtcInstant,
    failReason: FailReason.nullable(),
    regions: z.array(BlockedRegion).min(1).max(100).nullable(),
  }).superRefine((item, ctx) => {
    if ((item.status === 'Failed') !== (item.failReason !== null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['failReason'],
        message: 'failReason only when Failed',
      });
    }
    if ((item.status === 'Blocked') !== (item.regions !== null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['regions'],
        message: 'regions only when Blocked',
      });
    }
  });

  const DocumentList = object({ documents: z.array(DocumentItem) });

  // 200: the live version an earlier upload of the same ZIP made.
  const ImportedVersion = object({
    docId: Uuidv7,
    verId: Uuidv7,
    status: z.enum(['Uploaded', 'Blocked', 'PendingReview', 'Approved']),
  });

  // 202: the new version.
  const AcceptedVersion = object({
    docId: Uuidv7,
    verId: Uuidv7,
    status: z.literal('Uploaded'),
  });

  // The hash travels only in this body, never in a URL.
  const LookupRequest = object({ originalSha256: Sha256 });

  const LookupResponse = object({ document: DocumentItem.nullable() });

  // One result of an Approved version. `collectedAt` has the offset it was stored with.
  const ListedResult = object({
    id: Uuidv7,
    docId: Uuidv7,
    name: z.string().min(1).max(200),
    value: z.string().min(1).max(100),
    unit: z.string().max(50).nullable(),
    range: Range,
    flagPrinted: z.string().max(10).nullable(),
    flag: Flag,
    computedFlag: Flag,
    collectedAt: Instant,
    collectedHasTime: z.boolean(),
  });

  const ResultsResponse = object({ results: z.array(ListedResult) });

  const HealthResponse = object({ status: z.literal('ok') });

  return {
    Uuidv7,
    Sha256,
    Instant,
    UtcInstant,
    RowVersion,
    Box,
    Range,
    Flag,
    VersionStatus,
    Suggestion,
    ReviewResult,
    UnreadPlace,
    ReviewResponse,
    Correction,
    EnteredResult,
    Mapping,
    ApproveRequest,
    ApproveResponse,
    Problem,
    InvalidRequestProblem,
    AntiforgeryProblem,
    VersionChangedProblem,
    ApprovalErrorCode,
    InvalidApprovalProblem,
    ConsentRequiredProblem,
    PayloadTooLargeProblem,
    InvalidLookupProblem,
    InvalidConsentProblem,
    DailyLimitProblem,
    VersionInProgressProblem,
    UploadRule,
    InvalidUploadProblem,
    MeResponse,
    TextVersion,
    ConsentRequest,
    ConsentResponse,
    FailReason,
    BlockedRegion,
    DocumentItem,
    DocumentList,
    ImportedVersion,
    AcceptedVersion,
    LookupRequest,
    LookupResponse,
    ListedResult,
    ResultsResponse,
    HealthResponse,
  };
}

export const strict = createSchemas(true);
export const runtime = createSchemas(false);

export const {
  Uuidv7,
  Sha256,
  Instant,
  UtcInstant,
  RowVersion,
  Box,
  Range,
  Flag,
  VersionStatus,
  Suggestion,
  ReviewResult,
  UnreadPlace,
  ReviewResponse,
  Correction,
  EnteredResult,
  Mapping,
  ApproveRequest,
  ApproveResponse,
  Problem,
  InvalidRequestProblem,
  AntiforgeryProblem,
  VersionChangedProblem,
  ApprovalErrorCode,
  InvalidApprovalProblem,
  ConsentRequiredProblem,
  PayloadTooLargeProblem,
  InvalidLookupProblem,
  InvalidConsentProblem,
  DailyLimitProblem,
  VersionInProgressProblem,
  UploadRule,
  InvalidUploadProblem,
  MeResponse,
  TextVersion,
  ConsentRequest,
  ConsentResponse,
  FailReason,
  BlockedRegion,
  DocumentItem,
  DocumentList,
  ImportedVersion,
  AcceptedVersion,
  LookupRequest,
  LookupResponse,
  ListedResult,
  ResultsResponse,
  HealthResponse,
} = strict;

export type Box = z.infer<typeof Box>;
export type Range = z.infer<typeof Range>;
export type Flag = z.infer<typeof Flag>;
export type VersionStatus = z.infer<typeof VersionStatus>;
export type Suggestion = z.infer<typeof Suggestion>;
export type ReviewResult = z.infer<typeof ReviewResult>;
export type UnreadPlace = z.infer<typeof UnreadPlace>;
export type ReviewResponse = z.infer<typeof ReviewResponse>;
export type Correction = z.infer<typeof Correction>;
export type EnteredResult = z.infer<typeof EnteredResult>;
export type Mapping = z.infer<typeof Mapping>;
export type ApproveRequest = z.infer<typeof ApproveRequest>;
export type ApproveResponse = z.infer<typeof ApproveResponse>;
export type Problem = z.infer<typeof Problem>;
export type InvalidRequestProblem = z.infer<typeof InvalidRequestProblem>;
export type AntiforgeryProblem = z.infer<typeof AntiforgeryProblem>;
export type VersionChangedProblem = z.infer<typeof VersionChangedProblem>;
export type ApprovalErrorCode = z.infer<typeof ApprovalErrorCode>;
export type InvalidApprovalProblem = z.infer<typeof InvalidApprovalProblem>;
export type ConsentRequiredProblem = z.infer<typeof ConsentRequiredProblem>;
export type PayloadTooLargeProblem = z.infer<typeof PayloadTooLargeProblem>;
export type InvalidLookupProblem = z.infer<typeof InvalidLookupProblem>;
export type InvalidConsentProblem = z.infer<typeof InvalidConsentProblem>;
export type DailyLimitProblem = z.infer<typeof DailyLimitProblem>;
export type VersionInProgressProblem = z.infer<typeof VersionInProgressProblem>;
export type UploadRule = z.infer<typeof UploadRule>;
export type InvalidUploadProblem = z.infer<typeof InvalidUploadProblem>;
export type MeResponse = z.infer<typeof MeResponse>;
export type ConsentRequest = z.infer<typeof ConsentRequest>;
export type ConsentResponse = z.infer<typeof ConsentResponse>;
export type FailReason = z.infer<typeof FailReason>;
export type BlockedRegion = z.infer<typeof BlockedRegion>;
export type DocumentItem = z.infer<typeof DocumentItem>;
export type DocumentList = z.infer<typeof DocumentList>;
export type ImportedVersion = z.infer<typeof ImportedVersion>;
export type AcceptedVersion = z.infer<typeof AcceptedVersion>;
export type LookupRequest = z.infer<typeof LookupRequest>;
export type LookupResponse = z.infer<typeof LookupResponse>;
export type ListedResult = z.infer<typeof ListedResult>;
export type ResultsResponse = z.infer<typeof ResultsResponse>;
export type HealthResponse = z.infer<typeof HealthResponse>;
