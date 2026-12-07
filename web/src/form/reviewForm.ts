import { z } from 'zod';
import { isValidRange, isValidUnit, isValidValue } from '../api/value';
import type { Range, ReviewResponse, ReviewResult } from '../api/schemas';
import { t } from '../i18n';
import { dateTextOf, isValidDateText } from './collectedAt';

// The state of the correction form. Everything the user can type is text, as typed: nothing is
// converted until the request is built (approveRequest.ts). An empty text means null.

/** The longest text each field takes, as in the contract (`maxLength`). */
export const MAX_LENGTH = {
  name: 200,
  value: 100,
  unit: 50,
  rangeText: 2000,
  rangeLow: 50,
  rangeHigh: 50,
  collectedAt: 16, // "2026-04-10 07:25", not in the contract
};

export type FieldKey = keyof typeof MAX_LENGTH;

// A place is kept by its ordinal, as a row by its result id, so a reload that changes the list of
// unread places keeps the state of each place that is still there. The key has a letter in front
// because react-hook-form turns a number in a path into an array index.
export type PlaceKey = `p${number}`;
export const placeKey = (ordinal: number): PlaceKey => `p${ordinal}`;

/** The path of one text field of the form. A leaf, so its error is one message. */
export type FieldPath = `rows.${string}.${FieldKey}` | `places.${PlaceKey}.${FieldKey}`;

export type Decision = 'accepted' | 'rejected';
export type PlaceState = 'open' | 'entered' | 'dismissed';

// The fields of one result. A row of an extracted result and an unread place share them.
const resultFields = {
  value: z.string(),
  unit: z.string(),
  rangeText: z.string(),
  rangeLow: z.string(),
  rangeHigh: z.string(),
  collectedAt: z.string(),
};
type ResultFields = z.infer<z.ZodObject<typeof resultFields>>;

/** An empty text means null (no unit, no range limit). The one place that rule lives. */
export const nullIfEmpty = (text: string): string | null => (text === '' ? null : text);

function rangeKind(text: string | null, low: string | null, high: string | null): Range['kind'] {
  if (low !== null && high !== null) return 'interval';
  if (high !== null) return 'lt';
  if (low !== null) return 'gt';
  return text !== null ? 'text' : 'none';
}

// The reference range typed as three texts: as printed, and the two limits.
export function rangeOf(fields: Pick<ResultFields, 'rangeText' | 'rangeLow' | 'rangeHigh'>): Range {
  const text = nullIfEmpty(fields.rangeText);
  const low = nullIfEmpty(fields.rangeLow);
  const high = nullIfEmpty(fields.rangeHigh);
  return { text, low, high, kind: rangeKind(text, low, high) };
}

// The rules of the fields, in one place for rows and places. They use the shared rule of
// api/value.ts, so the form and the mock API (and later the real one) agree on what is valid.
interface FieldIssue {
  path: string;
  message: string;
}

const RANGE_FIELDS: (keyof ResultFields)[] = ['rangeText', 'rangeLow', 'rangeHigh'];
const noRange = { rangeText: '', rangeLow: '', rangeHigh: '' };

// `before` is the extracted result of a row. A field the user did not change is not checked: what
// the extraction read is not the user's input (a titre such as 1:160 must not block the approval
// of a row that was not touched). The date is always checked, because the approval needs one.
// A place has no `before`, so all its fields are checked.
function fieldIssues(fields: ResultFields, before?: ResultFields): FieldIssue[] {
  const invalidRange = t('form.invalidRange');
  // The range is one field to the user: when any of its three texts changed, all are checked.
  const rangeChanged = !before || RANGE_FIELDS.some((key) => before[key] !== fields[key]);
  const isChecked = (path: keyof ResultFields) => {
    if (path === 'collectedAt' || !before) return true;
    return RANGE_FIELDS.includes(path) ? rangeChanged : before[path] !== fields[path];
  };
  const checks: [keyof ResultFields, boolean, string][] = [
    ['value', isValidValue(fields.value), t('form.invalidValue')],
    ['unit', isValidUnit(nullIfEmpty(fields.unit)), t('form.invalidUnit')],
    // Each part of the range is checked alone, so its error lands on the field that is wrong.
    ['rangeText', isValidRange(rangeOf({ ...noRange, rangeText: fields.rangeText })), invalidRange],
    ['rangeLow', isValidRange(rangeOf({ ...noRange, rangeLow: fields.rangeLow })), invalidRange],
    ['rangeHigh', isValidRange(rangeOf({ ...noRange, rangeHigh: fields.rangeHigh })), invalidRange],
    ['collectedAt', isValidDateText(fields.collectedAt), t('form.invalidDate')],
  ];
  return checks
    .filter(([path, valid]) => !valid && isChecked(path))
    .map(([path, , message]) => ({ path, message }));
}

// Adds issues to the result of a check. Each `path` names a field, and react-hook-form shows the
// message next to it.
function report(ctx: z.core.ParsePayload, issues: FieldIssue[]) {
  for (const { path, message } of issues) {
    ctx.issues.push({ code: 'custom', input: ctx.value, path: [path], message });
  }
}

// A zod schema describes the shape of the form and its rules. A rejected row, and a place that
// is not entered, are not checked: nothing of them is sent.
const rowShape = z.object({ decision: z.enum(['accepted', 'rejected']), ...resultFields });

// The schema of the row of one result: its checks compare the fields with the extracted result.
const rowSchemaOf = (result: ReviewResult) =>
  rowShape.check((ctx) => {
    if (ctx.value.decision === 'accepted') {
      report(ctx, fieldIssues(ctx.value, rowDefaults(result)));
    }
  });

const placeSchema = z
  .object({ state: z.enum(['open', 'entered', 'dismissed']), name: z.string(), ...resultFields })
  .check((ctx) => {
    if (ctx.value.state !== 'entered') return;
    const noName = ctx.value.name.trim() === '';
    const nameIssue = noName ? [{ path: 'name', message: t('form.invalidName') }] : [];
    report(ctx, [...nameIssue, ...fieldIssues(ctx.value)]);
  });

export type RowValues = z.infer<typeof rowShape>;
export type PlaceValues = z.infer<typeof placeSchema>;
export interface FormValues {
  /** Rows by result id, so a reloaded review finds the row of each result that still exists. */
  rows: Record<string, RowValues>;
  /** Places by `placeKey` of their ordinal. */
  places: Record<string, PlaceValues>;
}

// The schema of the whole form, made for one review: it knows a row for each result of the review
// and a place for each unread place, and no other. After a reload the form can still hold the
// field of a result that is gone; the schema ignores it, so it neither blocks the approval nor
// reaches the request.
export function formSchemaOf(review: ReviewResponse) {
  return z.object({
    rows: z.object(
      Object.fromEntries(review.results.map((result) => [result.id, rowSchemaOf(result)])),
    ),
    places: z.object(
      Object.fromEntries(review.unread.map((place) => [placeKey(place.ordinal), placeSchema])),
    ),
  });
}

/** What a row shows before the user touches it: the result as extracted. */
export function rowDefaults(result: ReviewResult): RowValues {
  return {
    decision: 'accepted',
    value: result.value,
    unit: result.unit ?? '',
    rangeText: result.range.text ?? '',
    rangeLow: result.range.low ?? '',
    rangeHigh: result.range.high ?? '',
    collectedAt: dateTextOf(result.collectedAt, result.collectedHasTime),
  };
}

const placeDefaults: PlaceValues = {
  state: 'open',
  name: '',
  value: '',
  unit: '',
  rangeText: '',
  rangeLow: '',
  rangeHigh: '',
  collectedAt: '',
};

export function formDefaults(review: ReviewResponse): FormValues {
  return {
    rows: Object.fromEntries(review.results.map((result) => [result.id, rowDefaults(result)])),
    places: Object.fromEntries(
      review.unread.map((place) => [placeKey(place.ordinal), placeDefaults]),
    ),
  };
}

/** The results split by the user's decision. The one place that filter lives. */
export function splitResults(review: ReviewResponse, values: FormValues) {
  const isRejected = (result: ReviewResult) => values.rows[result.id]?.decision === 'rejected';
  return {
    rejected: review.results.filter(isRejected),
    accepted: review.results.filter((result) => !isRejected(result)),
  };
}

export interface Summary {
  accepted: number;
  rejected: number;
  entered: number;
  open: number;
}

// The counts the screen and the approve button need, derived from the form on every render:
// nothing is counted twice in state. A place the form does not know yet counts as open.
export function summarize(review: ReviewResponse, values: FormValues): Summary {
  const { accepted, rejected } = splitResults(review, values);
  const states = review.unread.map(
    (place) => values.places[placeKey(place.ordinal)]?.state ?? 'open',
  );
  return {
    accepted: accepted.length,
    rejected: rejected.length,
    entered: states.filter((state) => state === 'entered').length,
    open: states.filter((state) => state === 'open').length,
  };
}
