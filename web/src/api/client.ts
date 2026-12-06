import { runtime, type ReviewResponse, type VersionChangedProblem } from './schemas';

// Every way a call can fail, as a union the screen can switch on. A 409 always carries its
// problem, and only a 500 or 503 can carry a `Retry-After`.
export type ApiFailure =
  | { kind: 'conflict'; conflict: VersionChangedProblem } // 409
  | { kind: 'serverError' | 'unavailable'; retryAfterMs?: number } // 500, 503
  | { kind: 'badRequest' | 'unauthorized' | 'notFound' } // 400, 401, 404
  | { kind: 'network' } // no answer at all (offline, connection lost)
  | { kind: 'unexpected' }; // any other status, or an answer that does not match the contract

export type ApiErrorKind = ApiFailure['kind'];

// What TanStack Query hands to the screen as `error`.
export class ApiError extends Error {
  readonly failure: ApiFailure;

  constructor(failure: ApiFailure, cause?: unknown) {
    super(`API error: ${failure.kind}`, { cause });
    this.name = 'ApiError';
    this.failure = failure;
  }
}

/** The failure of any thrown value. Anything that is not an ApiError counts as unexpected. */
export function failureOf(error: unknown): ApiFailure {
  return error instanceof ApiError ? error.failure : { kind: 'unexpected' };
}

// `Retry-After` is a number of seconds in this contract. Anything else counts as absent.
function readRetryAfterMs(response: Response): number | undefined {
  const header = response.headers.get('Retry-After');
  if (header === null || !/^\d+$/.test(header)) return undefined;
  return Number(header) * 1000;
}

// The body is read only for a 409, because only its `versionStatus` changes what the screen shows.
async function toApiError(response: Response): Promise<ApiError> {
  switch (response.status) {
    case 400:
      return new ApiError({ kind: 'badRequest' });
    case 401:
      return new ApiError({ kind: 'unauthorized' });
    case 404:
      return new ApiError({ kind: 'notFound' });
    case 409: {
      const body = runtime.VersionChangedProblem.safeParse(await response.json().catch(() => null));
      return new ApiError(
        body.success ? { kind: 'conflict', conflict: body.data } : { kind: 'unexpected' },
      );
    }
    case 500:
    case 503:
      return new ApiError({
        kind: response.status === 500 ? 'serverError' : 'unavailable',
        retryAfterMs: readRetryAfterMs(response),
      });
    default:
      return new ApiError({ kind: 'unexpected' });
  }
}

async function fetchReview(
  docId: string,
  verId: string,
  signal?: AbortSignal,
): Promise<ReviewResponse> {
  let response: Response;
  try {
    // The API lives under /api, so the UI's own paths never collide with it.
    response = await fetch(`/api/documents/${docId}/versions/${verId}/review`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw new ApiError({ kind: 'network' }, cause);
  }
  if (!response.ok) throw await toApiError(response);

  // The runtime schema checks the answer against the contract and ignores fields it does not know.
  const parsed = runtime.ReviewResponse.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ApiError({ kind: 'unexpected' }, parsed.error);
  return parsed.data;
}

// GET /api/documents/{docId}/versions/{verId}/review (operationId getReview).
// Same origin, session cookie only: no token in the browser (ADR-0010).
// `signal` lets TanStack Query cancel the request when nobody needs the answer.
// Whatever fails, the caller gets an ApiError (a cancelled request stays as it is).
export async function getReview(
  docId: string,
  verId: string,
  signal?: AbortSignal,
): Promise<ReviewResponse> {
  try {
    return await fetchReview(docId, verId, signal);
  } catch (cause) {
    if (cause instanceof ApiError || signal?.aborted) throw cause;
    throw new ApiError({ kind: 'unexpected' }, cause);
  }
}
