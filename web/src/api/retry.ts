import { failureOf, type ApiError } from './client';

// The one retry rule of the review screen, for the read and the approval (spec review-screen, "Loading and error states").
// Starting values.
/** After a 500 or 503 the review call is tried again at most this many times (3 tries in all). */
export const REVIEW_MAX_RETRIES = 2;
/** The approval is tried again once by itself (2 tries in all). It is safe: see `rowVersion`. */
export const APPROVAL_MAX_RETRIES = 1;
/** The wait before a retry when the answer has no `Retry-After`. */
export const RETRY_DELAY_MS = 1000;
/** A `Retry-After` longer than this is not waited for: the message with the retry button shows. */
export const MAX_RETRY_AFTER_MS = 30_000;

// TanStack Query calls the function we give it as `retry` after each failed try, for a query and
// for a mutation alike. `failureCount` is 0 after the first failure. Return true to try again.
// Only a 500 or 503 is worth another try by itself: a 400, 401, 404, 409 or 422 would answer the
// same again, and a network error is left to the retry button.
// The type of `error` comes from `Register` in queryClient.ts. The parameter is typed ApiError
// so that it does not widen that type to Error.
function retryServerErrors(maxRetries: number) {
  return (failureCount: number, error: ApiError): boolean => {
    const failure = failureOf(error);
    if (failure.kind !== 'serverError' && failure.kind !== 'unavailable') return false;
    if (failure.retryAfterMs !== undefined && failure.retryAfterMs > MAX_RETRY_AFTER_MS) {
      return false;
    }
    return failureCount < maxRetries;
  };
}

export const shouldRetryReview = retryServerErrors(REVIEW_MAX_RETRIES);
export const shouldRetryApproval = retryServerErrors(APPROVAL_MAX_RETRIES);

// TanStack Query asks how long to wait before the next try, in milliseconds.
// `Retry-After` from the server wins over our own default.
export function retryDelay(_failureCount: number, error: ApiError): number {
  const failure = failureOf(error);
  return 'retryAfterMs' in failure ? (failure.retryAfterMs ?? RETRY_DELAY_MS) : RETRY_DELAY_MS;
}
