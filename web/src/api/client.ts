import type { z } from 'zod';
import {
  runtime,
  type ApproveRequest,
  type ApproveResponse,
  type InvalidApprovalProblem,
  type ReviewResponse,
  type VersionChangedProblem,
  type VersionStatus,
} from './schemas';

// Every way a call can fail, as a union the screen can switch on. A 409 and a 422 always carry
// their problem, and only a 500 or 503 can carry a `Retry-After`.
export type ApiFailure =
  | { kind: 'conflict'; conflict: VersionChangedProblem } // 409
  | { kind: 'rejected'; problem: InvalidApprovalProblem } // 422, the approval only
  | { kind: 'serverError' | 'unavailable'; retryAfterMs?: number } // 500, 503
  | { kind: 'antiforgery' } // 400 with the antiforgery problem, the approval only
  | { kind: 'configuration' } // no antiforgery token to send: the app is not set up for approval
  | { kind: 'badRequest' | 'unauthorized' | 'notFound' } // other 400, 401, 404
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

/** The status of the version a 409 reports, or undefined for any other error (or none). */
export function conflictStatusOf(error: unknown): VersionStatus | undefined {
  const failure = failureOf(error);
  return failure.kind === 'conflict' ? failure.conflict.versionStatus : undefined;
}

// `Retry-After` is a number of seconds in this contract. Anything else counts as absent.
function readRetryAfterMs(response: Response): number | undefined {
  const header = response.headers.get('Retry-After');
  if (header === null || !/^\d+$/.test(header)) return undefined;
  return Number(header) * 1000;
}

// The body is read only where it changes what the screen shows: a 409 (`versionStatus`), a 422
// (the errors) and a 400 (the antiforgery problem has a message of its own).
async function toApiError(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  switch (response.status) {
    case 400:
      return new ApiError({
        kind: runtime.AntiforgeryProblem.safeParse(body).success ? 'antiforgery' : 'badRequest',
      });
    case 401:
      return new ApiError({ kind: 'unauthorized' });
    case 404:
      return new ApiError({ kind: 'notFound' });
    case 409: {
      const problem = runtime.VersionChangedProblem.safeParse(body);
      return new ApiError(
        problem.success ? { kind: 'conflict', conflict: problem.data } : { kind: 'unexpected' },
      );
    }
    case 422: {
      const problem = runtime.InvalidApprovalProblem.safeParse(body);
      return new ApiError(
        problem.success ? { kind: 'rejected', problem: problem.data } : { kind: 'unexpected' },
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

// One call to the API: same origin, session cookie only (ADR-0010). Whatever fails, the caller
// gets an ApiError (a cancelled request stays as it is). The runtime schema checks the answer
// against the contract and ignores unknown fields.
async function callApi<T>(path: string, init: RequestInit, schema: z.ZodType<T>): Promise<T> {
  let response: Response | undefined;
  try {
    // The API lives under /api, so the UI's own paths never collide with it.
    response = await fetch(`/api${path}`, { credentials: 'same-origin', ...init });
    if (!response.ok) throw await toApiError(response);

    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new ApiError({ kind: 'unexpected' }, parsed.error);
    return parsed.data;
  } catch (cause) {
    if (init.signal?.aborted || cause instanceof ApiError) throw cause;
    // Without a response the fetch itself failed: offline or a lost connection.
    throw new ApiError({ kind: response ? 'unexpected' : 'network' }, cause);
  }
}

// GET /api/documents/{docId}/versions/{verId}/review (operationId getReview).
// `signal` lets TanStack Query cancel the request when nobody needs the answer.
export function getReview(
  docId: string,
  verId: string,
  signal?: AbortSignal,
): Promise<ReviewResponse> {
  return callApi(
    `/documents/${docId}/versions/${verId}/review`,
    { headers: { Accept: 'application/json' }, signal },
    runtime.ReviewResponse,
  );
}

// The token for the antiforgery header (ADR-0013, point 1). The header name and where the UI
// gets the token are placeholders, to check. This is the one place that knows the token: the
// sign-in change replaces this fixed development value with the real one, held in memory only.
// A production build has no token yet, so it refuses to send an approval instead of a fake one.
export function getAntiforgeryToken(): string {
  if (!import.meta.env.DEV) {
    throw new Error('No antiforgery token: the sign-in change must provide it');
  }
  return 'dev-antiforgery-token';
}

// POST /api/documents/{docId}/versions/{verId}/approve (operationId approveVersion).
export async function approveVersion(
  docId: string,
  verId: string,
  body: ApproveRequest,
): Promise<ApproveResponse> {
  let token: string;
  try {
    token = getAntiforgeryToken();
  } catch (cause) {
    // Not a failure of the API, and a new try would fail the same way: its own kind.
    throw new ApiError({ kind: 'configuration' }, cause);
  }
  return callApi(
    `/documents/${docId}/versions/${verId}/approve`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Antiforgery-Token': token,
      },
      body: JSON.stringify(body),
    },
    runtime.ApproveResponse,
  );
}
