import { delay, http, HttpResponse } from 'msw';
import type { z } from 'zod';
import {
  ApproveRequest,
  Uuidv7,
  type AntiforgeryProblem,
  type ApproveResponse,
  type InvalidApprovalProblem,
  type InvalidRequestProblem,
  type Problem,
  type VersionChangedProblem,
} from '../api/schemas';
import { checkApproval } from './approvalRules';
import { mock } from './mockApi';

// The handlers answer like the API (under /api) in contracts/api.v1.openapi.json, with the same
// codes and the same order of checks (spec review-contract): 401, 400 antiforgery token, 400 invalid
// request, 404, 409, 422.

type AnyProblem =
  | Problem
  | InvalidRequestProblem
  | AntiforgeryProblem
  | VersionChangedProblem
  | InvalidApprovalProblem;

// Errors of the API are `application/problem+json`, not plain JSON (RFC 9457).
function problem(body: AnyProblem, headers: Record<string, string> = {}) {
  return new HttpResponse(JSON.stringify(body), {
    status: body.status,
    headers: { 'Content-Type': 'application/problem+json', ...headers },
  });
}

const unauthorized = () =>
  problem({ type: 'about:blank', title: 'No valid session', status: 401 });
const notFound = () => problem({ type: 'about:blank', title: 'Not found', status: 404 });

const invalidRequest = (errors: { pointer: string }[]) =>
  problem({
    type: '/problems/invalid-request',
    title: 'The request is malformed',
    status: 400,
    errors: errors.map(({ pointer }) => ({ pointer, code: 'malformed' as const })),
  });

// A conflict carries the version's status and the current rowVersion (the screen acts on them).
const versionChanged = () =>
  problem({
    type: '/problems/version-changed',
    title: 'The version changed',
    status: 409,
    versionStatus: mock.versionStatus,
    rowVersion: mock.rowVersion,
  });

// Waits, counts the call and acts out a failure that a test or a developer asked for.
// Returns the response to send, or null to carry on with the normal checks.
async function begin(call: 'getReview' | 'approve'): Promise<Response | null> {
  if (mock.delayMs > 0) await delay(mock.delayMs);
  mock.countCall(call);

  const failure = mock.takeFailure();
  if (!failure) return null;
  switch (failure.kind) {
    case 'network':
      return HttpResponse.error();
    case 'unavailable':
      return problem(
        { type: 'about:blank', title: 'Service unavailable', status: 503 },
        failure.retryAfterSeconds === undefined
          ? {}
          : { 'Retry-After': String(failure.retryAfterSeconds) },
      );
    case 'serverError':
      return problem({ type: 'about:blank', title: 'Server error', status: 500 });
  }
}

// JSON Pointers of a zod issue: the path of the field, "" for the whole body, and for an unknown
// field the pointer of the field itself.
// A JSON Pointer escapes ~ as ~0 and / as ~1 (RFC 6901).
const pointerSegment = (segment: string) => segment.replace(/~/g, '~0').replace(/\//g, '~1');

function pointersOf(issue: z.core.$ZodIssue): string[] {
  const base = issue.path.map((part) => `/${pointerSegment(String(part))}`).join('');
  if (issue.code !== 'unrecognized_keys') return [base];
  return issue.keys.map((key) => `${base}/${pointerSegment(key)}`);
}

// Path parameters are text. A path id that is not a UUIDv7 is a malformed request (400).
function pathProblem(docId: string, verId: string): Response | null {
  const bad = [
    ...(Uuidv7.safeParse(docId).success ? [] : [{ pointer: 'docId' }]),
    ...(Uuidv7.safeParse(verId).success ? [] : [{ pointer: 'verId' }]),
  ];
  return bad.length > 0 ? invalidRequest(bad) : null;
}

const isThisVersion = (docId: string, verId: string) =>
  docId === mock.review.docId && verId === mock.review.verId;

export const handlers = [
  // getReview
  http.get('/api/documents/:docId/versions/:verId/review', async ({ params }) => {
    const forced = await begin('getReview');
    if (forced) return forced;

    if (!mock.signedIn) return unauthorized();
    const docId = String(params['docId']);
    const verId = String(params['verId']);
    const bad = pathProblem(docId, verId);
    if (bad) return bad;
    if (!isThisVersion(docId, verId)) return notFound();
    if (mock.versionStatus !== 'PendingReview') return versionChanged();

    return HttpResponse.json(
      { ...mock.review, rowVersion: mock.rowVersion },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }),

  // approveVersion
  http.post('/api/documents/:docId/versions/:verId/approve', async ({ params, request }) => {
    const forced = await begin('approve');
    if (forced) return forced;

    if (!mock.signedIn) return unauthorized();

    // The antiforgery token (ADR-0013): any non-empty one is accepted, a missing one is not.
    // The header name is a placeholder (contract, to check).
    if (!request.headers.get('X-Antiforgery-Token')) {
      return problem({
        type: '/problems/antiforgery-token',
        title: 'The antiforgery token is missing or wrong',
        status: 400,
      });
    }

    const docId = String(params['docId']);
    const verId = String(params['verId']);
    const bad = pathProblem(docId, verId);
    if (bad) return bad;
    const body = ApproveRequest.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      return invalidRequest(body.error.issues.flatMap(pointersOf).map((pointer) => ({ pointer })));
    }

    mock.recordApproval({
      body: body.data,
      antiforgeryToken: request.headers.get('X-Antiforgery-Token'),
      credentials: request.credentials,
    });

    if (!isThisVersion(docId, verId)) return notFound();

    // A version that is not waiting for review, or one that changed since the user saw it.
    if (mock.versionStatus !== 'PendingReview') return versionChanged();
    if (body.data.rowVersion !== mock.rowVersion) return versionChanged();

    const errors = checkApproval(body.data, mock.review);
    if (errors.length > 0) {
      return problem({
        type: '/problems/invalid-approval',
        title: 'The decision cannot be approved',
        status: 422,
        errors,
      });
    }

    mock.approve();
    const answer: ApproveResponse = { docId, verId, status: 'Approved' };
    return HttpResponse.json(answer);
  }),
];
