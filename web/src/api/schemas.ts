// The zod schemas of the API contract, in one place. Each one has the name of the schema in
// contracts/api.v1.openapi.json. The TypeScript types are inferred from them (z.infer), so a
// schema and its type cannot differ. A test parses every contracts/examples/api.v1.* file with
// them, so the UI and the contract cannot drift apart unseen.
//
// z.strictObject refuses a field the schema does not list, as "additionalProperties: false" does.
//
// A schema and its type share a name: `ReviewResult` the value parses an answer, `ReviewResult`
// the type describes what a parse returns.
import { z } from 'zod';

export const Uuidv7 = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

export const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);

// A time with an offset (as in text.v1).
export const Instant = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/);

// Opaque: the UI sends back exactly what it was shown (ADR-0006, point 6).
export const RowVersion = z.string().regex(/^[A-Za-z0-9+/]{11}=$/);

// Fractions of the page from the top left.
export const Box = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});
export type Box = z.infer<typeof Box>;

export const Range = z.strictObject({
  text: z.string().max(2000).nullable(),
  low: z.string().max(50).nullable(),
  high: z.string().max(50).nullable(),
  kind: z.enum(['interval', 'lt', 'gt', 'text', 'none']),
});
export type Range = z.infer<typeof Range>;

export const Flag = z.enum(['H', 'L']).nullable();
export type Flag = z.infer<typeof Flag>;

export const VersionStatus = z.enum([
  'Uploaded',
  'Blocked',
  'PendingReview',
  'Approved',
  'Archived',
  'Superseded',
  'Failed',
]);
export type VersionStatus = z.infer<typeof VersionStatus>;

export const Suggestion = z.strictObject({
  parameter: z.string().min(1).max(64),
  source: z.enum(['alias', 'icd9', 'similarName', 'model']),
});
export type Suggestion = z.infer<typeof Suggestion>;

export const ReviewResult = z.strictObject({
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
export type ReviewResult = z.infer<typeof ReviewResult>;

// A place where a result could not be read (ADR-0018).
export const UnreadPlace = z.strictObject({
  ordinal: z.int().min(0),
  page: z.int().min(1),
  bbox: Box.nullable(),
  fields: z.array(z.enum(['name', 'value', 'unit', 'range', 'other'])).min(1),
});
export type UnreadPlace = z.infer<typeof UnreadPlace>;

export const ReviewResponse = z.strictObject({
  docId: Uuidv7,
  verId: Uuidv7,
  status: z.literal('PendingReview'),
  rowVersion: RowVersion,
  results: z.array(ReviewResult).min(1),
  unread: z.array(UnreadPlace),
});
export type ReviewResponse = z.infer<typeof ReviewResponse>;

export const Correction = z.strictObject({
  resultId: Uuidv7,
  value: z.string().min(1).max(100).optional(),
  unit: z.string().max(50).nullable().optional(),
  range: Range.optional(),
  condition: z.string().max(100).nullable().optional(),
  collectedAt: Instant.optional(),
  collectedHasTime: z.boolean().optional(),
});
export type Correction = z.infer<typeof Correction>;

// A result the user typed at an unread place (ADR-0018).
export const EnteredResult = z.strictObject({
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
export type EnteredResult = z.infer<typeof EnteredResult>;

export const Mapping = z.strictObject({
  name: z.string().min(1).max(200),
  material: z.string().max(100).nullable(),
  condition: z.string().max(100).nullable(),
  parameter: z.string().min(1).max(64),
});
export type Mapping = z.infer<typeof Mapping>;

export const ApproveRequest = z.strictObject({
  rowVersion: RowVersion,
  corrections: z.array(Correction),
  rejected: z.array(Uuidv7),
  entered: z.array(EnteredResult),
  dismissed: z.array(z.int().min(0)),
  mappings: z.array(Mapping),
});
export type ApproveRequest = z.infer<typeof ApproveRequest>;

export const ApproveResponse = z.strictObject({
  docId: Uuidv7,
  verId: Uuidv7,
  status: z.literal('Approved'),
});
export type ApproveResponse = z.infer<typeof ApproveResponse>;

// Problem details (RFC 9457). `status` is the HTTP status. A problem never holds document content.
export const Problem = z.strictObject({
  type: z.string(),
  title: z.string().min(1),
  status: z.int().min(400).max(599),
  detail: z.string().optional(),
  instance: z.string().optional(),
});
export type Problem = z.infer<typeof Problem>;

export const InvalidRequestProblem = z.strictObject({
  type: z.literal('/problems/invalid-request'),
  title: z.string().min(1),
  status: z.literal(400),
  detail: z.string().optional(),
  instance: z.string().optional(),
  errors: z
    .array(z.strictObject({ pointer: z.string(), code: z.literal('malformed') }))
    .optional(),
});
export type InvalidRequestProblem = z.infer<typeof InvalidRequestProblem>;

export const AntiforgeryProblem = z.strictObject({
  type: z.literal('/problems/antiforgery-token'),
  title: z.string().min(1),
  status: z.literal(400),
  detail: z.string().optional(),
  instance: z.string().optional(),
});
export type AntiforgeryProblem = z.infer<typeof AntiforgeryProblem>;

// 409. `versionStatus` is the version's status; `status` is the HTTP status (409).
export const VersionChangedProblem = z.strictObject({
  type: z.literal('/problems/version-changed'),
  title: z.string().min(1),
  status: z.literal(409),
  detail: z.string().optional(),
  instance: z.string().optional(),
  versionStatus: VersionStatus,
  rowVersion: RowVersion,
});
export type VersionChangedProblem = z.infer<typeof VersionChangedProblem>;

export const ApprovalErrorCode = z.enum([
  'noAcceptedResult',
  'unreadOpen',
  'unreadUnknown',
  'resultUnknown',
  'mappingUnknown',
  'collectedAtMissing',
  'invalidValue',
  'duplicate',
]);
export type ApprovalErrorCode = z.infer<typeof ApprovalErrorCode>;

export const InvalidApprovalProblem = z.strictObject({
  type: z.literal('/problems/invalid-approval'),
  title: z.string().min(1),
  status: z.literal(422),
  detail: z.string().optional(),
  instance: z.string().optional(),
  // A JSON Pointer into the request body, and a code.
  errors: z.array(z.strictObject({ pointer: z.string(), code: ApprovalErrorCode })).min(1),
});
export type InvalidApprovalProblem = z.infer<typeof InvalidApprovalProblem>;
