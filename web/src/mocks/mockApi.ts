import type { ApproveRequest, ReviewResponse, VersionStatus } from '../api/schemas';
import { reviewResponse } from '../fixtures/reviewResponse';
import { nextRowVersion } from './rowVersion';

// The state of the mock API, and the small API that dev tools and tests use to change it.
// The handlers (handlers.ts) read it on every request, so a change shows in the next call.

/** What `fail` can make the API do. `network` is a lost connection: no answer at all. */
export type ForcedFailure = 'serverError' | 'unavailable' | 'network';

interface Failure {
  kind: ForcedFailure;
  /** How many calls still fail. The failure ends after the last one. */
  remaining: number;
  retryAfterSeconds?: number;
}

/** What an approval request carried, kept so a test can check it. */
export interface RecordedApproval {
  body: ApproveRequest;
  antiforgeryToken: string | null;
  credentials: RequestCredentials;
}

interface State {
  review: ReviewResponse;
  versionStatus: VersionStatus;
  rowVersion: string;
  signedIn: boolean;
  delayMs: number;
  failure: Failure | null;
  calls: { getReview: number; approve: number };
  approvals: RecordedApproval[];
}

function initialState(): State {
  return {
    review: structuredClone(reviewResponse),
    versionStatus: 'PendingReview',
    rowVersion: reviewResponse.rowVersion,
    signedIn: true,
    delayMs: 0,
    failure: null,
    calls: { getReview: 0, approve: 0 },
    approvals: [],
  };
}

let state = initialState();

export const mock = {
  /** Back to the start: the example review, signed in, no failure, no delay, no calls counted. */
  reset() {
    state = initialState();
  },

  // What the handlers read and change.
  get review() {
    return state.review;
  },
  get versionStatus() {
    return state.versionStatus;
  },
  get rowVersion() {
    return state.rowVersion;
  },
  get signedIn() {
    return state.signedIn;
  },
  get delayMs() {
    return state.delayMs;
  },
  get calls() {
    return { ...state.calls };
  },
  /** The well-formed approval requests received so far, in order. */
  get approvals() {
    return [...state.approvals];
  },

  // What a test or a developer changes.
  /** Every call answers 401 until `reset`. */
  signOut() {
    state.signedIn = false;
  },
  /** The version is in another status, as if it changed meanwhile. The rowVersion moves too. */
  setVersionStatus(status: VersionStatus) {
    state.versionStatus = status;
    state.rowVersion = nextRowVersion(state.rowVersion);
  },
  /** The rowVersion moves while the status stays, as if another tab changed the version. */
  changeRowVersion() {
    state.rowVersion = nextRowVersion(state.rowVersion);
  },
  /** A wait before every answer, so the loading state is visible in the browser. */
  setDelay(ms: number) {
    state.delayMs = ms;
  },
  /**
   * The next `times` calls (default: all) fail with a 500, a 503 or a lost connection.
   * `times: 0` fails none.
   * `retryAfterSeconds` is sent as `Retry-After` on a 503.
   */
  fail(kind: ForcedFailure, options: { times?: number; retryAfterSeconds?: number } = {}) {
    const times = options.times ?? Infinity;
    state.failure = times <= 0 ? null : {
      kind,
      remaining: times,
      retryAfterSeconds: options.retryAfterSeconds,
    };
  },

  // Used by the handlers only.
  countCall(call: 'getReview' | 'approve') {
    state.calls[call] += 1;
  },
  recordApproval(approval: RecordedApproval) {
    state.approvals.push(approval);
  },
  /** The failure to act out for this call, or null. Counts it. */
  takeFailure(): Failure | null {
    const failure = state.failure;
    if (!failure) return null;
    failure.remaining -= 1;
    if (failure.remaining <= 0) state.failure = null;
    return failure;
  },
  approve() {
    state.versionStatus = 'Approved';
    state.rowVersion = nextRowVersion(state.rowVersion);
  },
};
