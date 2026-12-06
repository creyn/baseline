import type { ApiError } from './client';

// The one retry rule of the review screen (design.md, "Retry"). Starting values.
/** After a 500 or 503 the review call is tried again at most this many times (3 tries in all). */
export const REVIEW_MAX_RETRIES = 2;
/** The wait before a retry when the answer has no `Retry-After`. */
export const RETRY_DELAY_MS = 1000;

// TanStack Query calls this after each failed try. `failureCount` counts the failures so far,
// minus one: it is 0 after the first failure. Return true to try again.
// Only a 500 or 503 is worth another try by itself. A 400, 401, 404 or 409 would answer the same
// again, and a network error is left to the retry button.
// The parameter is typed ApiError, so `useQuery` also learns that its `error` is an ApiError.
export function shouldRetryReview(failureCount: number, error: ApiError): boolean {
  const retryable = error.kind === 'serverError' || error.kind === 'unavailable';
  return retryable && failureCount < REVIEW_MAX_RETRIES;
}

// TanStack Query calls this to ask how long to wait before the next try, in milliseconds.
// `Retry-After` from the server wins over our own default.
export function reviewRetryDelay(_failureCount: number, error: ApiError): number {
  return error.retryAfterMs ?? RETRY_DELAY_MS;
}
