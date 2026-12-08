import { isValidRange, isValidUnit, isValidValue } from '../api/value';
import type { ApprovalErrorCode, ApproveRequest, ReviewResponse } from '../api/schemas';

export interface ApprovalError {
  pointer: string;
  code: ApprovalErrorCode;
}

const sameKey = (
  a: { name: string; material: string | null; condition: string | null },
  b: { name: string; material: string | null; condition: string | null },
) => a.name === b.name && a.material === b.material && a.condition === b.condition;

// The rules of the review (the 422 codes in openspec/specs/review-contract/spec.md). The request is already well formed.
// Returns every error it finds, as the API does, with the JSON Pointer of the field.
export function checkApproval(request: ApproveRequest, review: ReviewResponse): ApprovalError[] {
  const errors: ApprovalError[] = [];
  const add = (pointer: string, code: ApprovalErrorCode) => errors.push({ pointer, code });

  const resultIds = new Set(review.results.map((r) => r.id));
  const ordinals = new Set(review.unread.map((u) => u.ordinal));

  const corrected = new Set<string>();
  request.corrections.forEach((correction, i) => {
    if (!resultIds.has(correction.resultId)) add(`/corrections/${i}/resultId`, 'resultUnknown');
    else if (corrected.has(correction.resultId)) add(`/corrections/${i}`, 'duplicate');
    corrected.add(correction.resultId);
    if (correction.value !== undefined && !isValidValue(correction.value)) {
      add(`/corrections/${i}/value`, 'invalidValue');
    }
    if (correction.unit !== undefined && !isValidUnit(correction.unit)) {
      add(`/corrections/${i}/unit`, 'invalidValue');
    }
    if (correction.range !== undefined && !isValidRange(correction.range)) {
      add(`/corrections/${i}/range`, 'invalidValue');
    }
  });

  const rejected = new Set<string>();
  request.rejected.forEach((id, i) => {
    if (!resultIds.has(id)) add(`/rejected/${i}`, 'resultUnknown');
    else if (corrected.has(id) || rejected.has(id)) add(`/rejected/${i}`, 'duplicate');
    rejected.add(id);
  });

  const entered = new Set<number>();
  request.entered.forEach((result, i) => {
    if (!ordinals.has(result.unreadOrdinal)) add(`/entered/${i}/unreadOrdinal`, 'unreadUnknown');
    else if (entered.has(result.unreadOrdinal)) add(`/entered/${i}`, 'duplicate');
    entered.add(result.unreadOrdinal);
    if (!isValidValue(result.value)) add(`/entered/${i}/value`, 'invalidValue');
    if (!isValidUnit(result.unit)) add(`/entered/${i}/unit`, 'invalidValue');
    if (!isValidRange(result.range)) add(`/entered/${i}/range`, 'invalidValue');
  });

  const dismissed = new Set<number>();
  request.dismissed.forEach((ordinal, i) => {
    if (!ordinals.has(ordinal)) add(`/dismissed/${i}`, 'unreadUnknown');
    else if (entered.has(ordinal) || dismissed.has(ordinal)) add(`/dismissed/${i}`, 'duplicate');
    dismissed.add(ordinal);
  });

  // A place that is neither entered nor dismissed is still open.
  if (review.unread.some((u) => !entered.has(u.ordinal) && !dismissed.has(u.ordinal))) {
    add('/dismissed', 'unreadOpen');
  }

  // Results not named in `rejected` are accepted.
  const accepted = review.results.filter((r) => !rejected.has(r.id));
  const enteredKeys = request.entered.map((e) => ({
    name: e.name,
    material: e.material ?? null,
    condition: e.condition ?? null,
  }));
  if (accepted.length + enteredKeys.length === 0) add('/rejected', 'noAcceptedResult');

  const dated = new Set(
    request.corrections.filter((c) => c.collectedAt !== undefined).map((c) => c.resultId),
  );
  if (accepted.some((r) => r.collectedAt === null && !dated.has(r.id))) {
    add('/corrections', 'collectedAtMissing');
  }

  // A mapping applies to the accepted and entered results with the same name, material and
  // condition as printed. One that matches none is an error, and so is a repeated key.
  const knownKeys = [...accepted, ...enteredKeys];
  request.mappings.forEach((mapping, i) => {
    if (!knownKeys.some((key) => sameKey(key, mapping))) add(`/mappings/${i}`, 'mappingUnknown');
    else if (request.mappings.slice(0, i).some((earlier) => sameKey(earlier, mapping))) {
      add(`/mappings/${i}`, 'duplicate');
    }
  });

  return errors;
}
