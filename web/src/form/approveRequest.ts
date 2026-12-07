import type {
  ApprovalErrorCode,
  ApproveRequest,
  Correction,
  EnteredResult,
  InvalidApprovalProblem,
  ReviewResponse,
  ReviewResult,
} from '../api/schemas';
import { instantOf, normalizeDateText, offsetOf } from './collectedAt';
import {
  nullIfEmpty,
  placeKey,
  rangeOf,
  rowDefaults,
  splitResults,
  type FormValues,
  type PlaceKey,
  type PlaceValues,
  type RowValues,
} from './reviewForm';

// Only the fields the user changed, so an unchanged field is never sent (screen spec). The
// extracted result is the reference: `rowDefaults` is what the row showed before any change.
function correctionOf(
  result: ReviewResult,
  row: RowValues,
  documentOffset: string | undefined,
): Correction | null {
  const before = rowDefaults(result);
  const correction: Correction = { resultId: result.id };

  if (row.value !== before.value) correction.value = row.value;
  if (row.unit !== before.unit) correction.unit = nullIfEmpty(row.unit);
  if (
    row.rangeText !== before.rangeText ||
    row.rangeLow !== before.rangeLow ||
    row.rangeHigh !== before.rangeHigh
  ) {
    correction.range = rangeOf(row);
  }
  // The date keeps the offset of the original, or the document's when the result had no date.
  if (normalizeDateText(row.collectedAt) !== before.collectedAt) {
    const offset = result.collectedAt === null ? documentOffset : offsetOf(result.collectedAt);
    Object.assign(correction, instantOf(row.collectedAt, offset));
  }

  return Object.keys(correction).length > 1 ? correction : null;
}

function enteredOf(
  ordinal: number,
  place: PlaceValues,
  documentOffset: string | undefined,
): EnteredResult {
  return {
    unreadOrdinal: ordinal,
    name: place.name,
    value: place.value,
    unit: nullIfEmpty(place.unit),
    range: rangeOf(place),
    ...instantOf(place.collectedAt, documentOffset),
  };
}

// The body of the approval, as in the contract: the `rowVersion` the review showed, the changes
// of accepted rows, the rejected ids, the results typed at unread places, and the dismissed
// places. The form is valid when this runs (react-hook-form checks it first).
// `review` is the list of what exists; stale keys in the form are ignored.
export function buildApproveRequest(review: ReviewResponse, values: FormValues): ApproveRequest {
  const { accepted, rejected } = splitResults(review, values);
  // The offset of the document: the first result that has a date. Without one, the browser's.
  const firstDate = review.results.find((result) => result.collectedAt !== null)?.collectedAt;
  const documentOffset = firstDate ? offsetOf(firstDate) : undefined;
  const places = review.unread.map((place) => ({
    ordinal: place.ordinal,
    values: values.places[placeKey(place.ordinal)],
  }));

  return {
    rowVersion: review.rowVersion,
    corrections: accepted.flatMap((result) => {
      const row = values.rows[result.id];
      const correction = row && correctionOf(result, row, documentOffset);
      return correction ? [correction] : [];
    }),
    rejected: rejected.map((r) => r.id),
    entered: places.flatMap(({ ordinal, values: place }) =>
      place?.state === 'entered' ? [enteredOf(ordinal, place, documentOffset)] : [],
    ),
    dismissed: places
      .filter(({ values: place }) => place?.state === 'dismissed')
      .map(({ ordinal }) => ordinal),
    mappings: [],
  };
}

type EditableField = 'value' | 'unit' | 'rangeText';

/** A field of the form that the server found wrong, with the code it gave. */
export type ServerFieldError =
  | { name: `rows.${string}.${EditableField}`; code: ApprovalErrorCode }
  | { name: `places.${PlaceKey}.${EditableField}`; code: ApprovalErrorCode };

// The JSON Pointer of a 422 error names a place in the request body: `/corrections/2/value`.
// This finds the field of the form it came from. A pointer that names no single field
// (`/rejected`, `/dismissed`, `/mappings/0`) has none, and its message is shown for the form.
// A pointer to `/range` always marks the field of the printed range text, because the contract
// sends one range object and the pointer does not say which of the three fields was wrong.
const FIELD_OF_POINTER: Record<string, EditableField> = {
  value: 'value',
  unit: 'unit',
  range: 'rangeText',
};

export function serverFieldErrors(
  problem: InvalidApprovalProblem,
  request: ApproveRequest,
): ServerFieldError[] {
  return problem.errors.flatMap(({ pointer, code }): ServerFieldError[] => {
    const [, list, index, key] = pointer.split('/');
    const field = FIELD_OF_POINTER[key ?? ''];
    if (!field || index === undefined) return [];

    if (list === 'corrections') {
      const resultId = request.corrections[Number(index)]?.resultId;
      return resultId ? [{ name: `rows.${resultId}.${field}`, code }] : [];
    }
    if (list === 'entered') {
      const ordinal = request.entered[Number(index)]?.unreadOrdinal;
      return ordinal === undefined ? [] : [{ name: `places.${placeKey(ordinal)}.${field}`, code }];
    }
    return [];
  });
}
