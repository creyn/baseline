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
  collectedAt: 16, // "2026-04-10 07:25"
};

export type FieldKey = keyof typeof MAX_LENGTH;
/** The path of one text field of the form. A leaf, so its error is one message. */
export type FieldPath = `rows.${string}.${FieldKey}` | `places.${number}.${FieldKey}`;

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

// The reference range typed as three texts: as printed, and the two limits.
export function rangeOf(fields: Pick<ResultFields, 'rangeText' | 'rangeLow' | 'rangeHigh'>): Range {
  const orNull = (text: string) => (text === '' ? null : text);
  const text = orNull(fields.rangeText);
  const low = orNull(fields.rangeLow);
  const high = orNull(fields.rangeHigh);
  const kind: Range['kind'] =
    low !== null && high !== null
      ? 'interval'
      : high !== null
        ? 'lt'
        : low !== null
          ? 'gt'
          : text !== null
            ? 'text'
            : 'none';
  return { text, low, high, kind };
}

// The rules of the fields, in one place for rows and places. They use the shared rule of
// api/value.ts, so the form and the mock API (and later the real one) agree on what is valid.
interface FieldIssue {
  path: string;
  message: string;
}

const noRange = { rangeText: '', rangeLow: '', rangeHigh: '' };

function fieldIssues(fields: ResultFields): FieldIssue[] {
  const invalidRange = t('form.invalidRange');
  const checks: [string, boolean, string][] = [
    ['value', isValidValue(fields.value), t('form.invalidValue')],
    ['unit', isValidUnit(fields.unit === '' ? null : fields.unit), t('form.invalidUnit')],
    // Each part of the range is checked alone, so its error lands on the field that is wrong.
    ['rangeText', isValidRange(rangeOf({ ...noRange, rangeText: fields.rangeText })), invalidRange],
    ['rangeLow', isValidRange(rangeOf({ ...noRange, rangeLow: fields.rangeLow })), invalidRange],
    ['rangeHigh', isValidRange(rangeOf({ ...noRange, rangeHigh: fields.rangeHigh })), invalidRange],
    ['collectedAt', isValidDateText(fields.collectedAt), t('form.invalidDate')],
  ];
  return checks.filter(([, valid]) => !valid).map(([path, , message]) => ({ path, message }));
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
const rowSchema = z
  .object({ decision: z.enum(['accepted', 'rejected']), ...resultFields })
  .check((ctx) => {
    if (ctx.value.decision === 'accepted') report(ctx, fieldIssues(ctx.value));
  });

const placeSchema = z
  .object({ state: z.enum(['open', 'entered', 'dismissed']), name: z.string(), ...resultFields })
  .check((ctx) => {
    if (ctx.value.state !== 'entered') return;
    const noName = ctx.value.name.trim() === '';
    const nameIssue = noName ? [{ path: 'name', message: t('form.invalidName') }] : [];
    report(ctx, [...nameIssue, ...fieldIssues(ctx.value)]);
  });

export type RowValues = z.infer<typeof rowSchema>;
export type PlaceValues = z.infer<typeof placeSchema>;
export interface FormValues {
  /** Rows by result id, so a reloaded review finds the row of each result that still exists. */
  rows: Record<string, RowValues>;
  /** Places by position in `review.unread`. */
  places: PlaceValues[];
}

// The schema of the whole form, made for one review: it knows a row for each result of the review
// and no other. After a reload the form can still hold the field of a result that is gone; the
// schema ignores it, so it neither blocks the approval nor reaches the request.
export function formSchemaOf(review: ReviewResponse) {
  return z.object({
    rows: z.object(Object.fromEntries(review.results.map((result) => [result.id, rowSchema]))),
    places: z.array(placeSchema),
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
    places: review.unread.map(() => placeDefaults),
  };
}

export interface Summary {
  accepted: number;
  rejected: number;
  entered: number;
  open: number;
}

// The counts the screen and the approve button need, derived from the form on every render:
// nothing is counted twice in state.
export function summarize(review: ReviewResponse, values: FormValues): Summary {
  const rejected = review.results.filter((r) => values.rows[r.id]?.decision === 'rejected').length;
  const placeStates = values.places.map((place) => place.state);
  return {
    accepted: review.results.length - rejected,
    rejected,
    entered: placeStates.filter((state) => state === 'entered').length,
    open: placeStates.filter((state) => state === 'open').length,
  };
}
