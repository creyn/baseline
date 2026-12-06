import type { Range } from './schemas';

// The rule for a value, a unit and a range typed by the user. One copy: the mock API uses it
// to answer 422 `invalidValue`, and the correction form (form/reviewForm.ts) uses it, so both agree.
// Text travels as typed: nothing here converts a decimal comma to a dot (ADR-0011).

const NUMBER = /^-?\d+(?:[.,]\d+)?$/;

/** A number (decimal comma or dot, optional minus), `<` or `>` before it, or printed words. */
export function isValidValue(text: string): boolean {
  const value = text.trim();
  if (value === '') return false;
  // Words without digits, such as "nie wykryto", are printed results.
  // Only plus signs ("+", "++", "+++") are printed results too, as on a urine strip.
  if (!/\d/.test(value)) return /\p{L}/u.test(value) || /^\++$/.test(value);
  // Digits mixed with other text, such as "12,5,3", are refused.
  return NUMBER.test(value.replace(/^[<>]\s*/, ''));
}

/** No unit (null) or a non-empty one. A unit may hold digits, as in "10^9/l". */
export function isValidUnit(unit: string | null): boolean {
  return unit === null || unit.trim() !== '';
}

/** The printed text, if any, is not empty, and the limits are numbers or null. */
export function isValidRange(range: Range): boolean {
  if (range.text !== null && range.text.trim() === '') return false;
  return [range.low, range.high].every((limit) => limit === null || NUMBER.test(limit.trim()));
}
