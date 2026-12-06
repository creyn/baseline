import { ReviewResponse, VersionChangedProblem } from './schemas';

// Every way a call can fail, as one value the screen can switch on. TanStack Query gives an
// `error` to the component, and with a type like this the component does not guess from a status.
export type ApiErrorKind =
  | 'badRequest' // 400
  | 'unauthorized' // 401
  | 'notFound' // 404
  | 'conflict' // 409, with `conflict` set
  | 'serverError' // 500
  | 'unavailable' // 503
  | 'network' // no answer at all (offline, connection lost)
  | 'unexpected'; // any other status, or an answer that does not match the contract

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  /** The 409 problem: the version's status and rowVersion. Only for kind 'conflict'. */
  readonly conflict?: VersionChangedProblem;
  /** The `Retry-After` header in milliseconds, when the answer had one. */
  readonly retryAfterMs?: number;

  constructor(
    kind: ApiErrorKind,
    options: { conflict?: VersionChangedProblem; retryAfterMs?: number; cause?: unknown } = {},
  ) {
    super(`API error: ${kind}`, { cause: options.cause });
    this.name = 'ApiError';
    this.kind = kind;
    this.conflict = options.conflict;
    this.retryAfterMs = options.retryAfterMs;
  }
}

// `Retry-After` is a number of seconds in this contract. Anything else counts as absent.
function readRetryAfterMs(response: Response): number | undefined {
  const header = response.headers.get('Retry-After');
  if (header === null || !/^\d+$/.test(header)) return undefined;
  return Number(header) * 1000;
}

// Turns a failed response into an ApiError. The body is read only for a 409, because only the
// 409 body (versionStatus) changes what the screen shows.
async function toApiError(response: Response): Promise<ApiError> {
  switch (response.status) {
    case 400:
      return new ApiError('badRequest');
    case 401:
      return new ApiError('unauthorized');
    case 404:
      return new ApiError('notFound');
    case 409: {
      const body = VersionChangedProblem.safeParse(await response.json().catch(() => null));
      return body.success
        ? new ApiError('conflict', { conflict: body.data })
        : new ApiError('unexpected');
    }
    case 500:
      return new ApiError('serverError', { retryAfterMs: readRetryAfterMs(response) });
    case 503:
      return new ApiError('unavailable', { retryAfterMs: readRetryAfterMs(response) });
    default:
      return new ApiError('unexpected');
  }
}

// GET /documents/{docId}/versions/{verId}/review (operationId getReview).
// Same origin, session cookie only: no token in the browser (ADR-0010).
// `signal` lets TanStack Query cancel the request when the screen goes away.
export async function getReview(
  docId: string,
  verId: string,
  signal?: AbortSignal,
): Promise<ReviewResponse> {
  let response: Response;
  try {
    response = await fetch(`/documents/${docId}/versions/${verId}/review`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (cause) {
    // A cancelled request must stay an AbortError, so TanStack Query can tell it from a failure.
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError('network', { cause });
  }
  if (!response.ok) throw await toApiError(response);

  // Check the answer against the contract. A body that does not match is an error, not data.
  const parsed = ReviewResponse.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ApiError('unexpected', { cause: parsed.error });
  return parsed.data;
}
