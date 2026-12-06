// These tests call the mock API with plain `fetch`, with no React: the handlers are the contract's
// answers, so they get their own tests. (src/test/setup.ts starts the MSW server.)
import approveExample from '../../../contracts/examples/api.v1.approve-request.json';
import {
  ApproveRequest,
  ApproveResponse,
  InvalidApprovalProblem,
  ReviewResponse,
  VersionChangedProblem,
} from '../api/schemas';
import { reviewResponse } from '../fixtures/reviewResponse';
import { mock } from './mockApi';
import { nextRowVersion } from './rowVersion';

const { docId, verId } = reviewResponse;
const base = `/api/documents/${docId}/versions/${verId}`;
const validApproval = ApproveRequest.parse(approveExample);
const otherId = '019ab3c4-0000-7000-8000-000000000999';

function getReview(url = `${base}/review`) {
  return fetch(url);
}

// Posts an approval. `token: null` sends no antiforgery header.
function approve(body: unknown, options: { token?: string | null; url?: string } = {}) {
  const token = options.token === undefined ? 'test-token' : options.token;
  return fetch(options.url ?? `${base}/approve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token === null ? {} : { 'X-Antiforgery-Token': token }),
    },
    body: JSON.stringify(body),
  });
}

async function errorCodes(response: Response) {
  const problem = InvalidApprovalProblem.parse(await response.json());
  return problem.errors.map((e) => `${e.code} ${e.pointer}`);
}

describe('the rowVersion counter', () => {
  it('adds one to the 8-byte value, with a carry', () => {
    expect(nextRowVersion('AAAAAAAAB9A=')).toBe('AAAAAAAAB9E=');
    expect(nextRowVersion('AAAAAAAAAP8=')).toBe('AAAAAAAAAQA=');
  });
});

describe('GET review', () => {
  it('answers 200 with the example, as the schema says, and no-store', async () => {
    const response = await getReview();
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(ReviewResponse.parse(await response.json())).toEqual(reviewResponse);
  });

  it('answers 400 for a path id that is not a UUIDv7', async () => {
    const response = await getReview(`/api/documents/nope/versions/${verId}/review`);
    expect(response.status).toBe(400);
    expect(response.headers.get('Content-Type')).toBe('application/problem+json');
    expect(await response.json()).toMatchObject({ type: '/problems/invalid-request' });
  });

  it('answers 401 without a session, before every other check', async () => {
    mock.signOut();
    expect((await getReview(`/api/documents/nope/versions/x/review`)).status).toBe(401);
  });

  it('answers 404 for a version that does not exist (or is another user’s)', async () => {
    const response = await getReview(`/api/documents/${otherId}/versions/${verId}/review`);
    expect(response.status).toBe(404);
  });

  it.each(['Uploaded', 'Blocked', 'Approved', 'Archived', 'Superseded', 'Failed'] as const)(
    'answers 409 with versionStatus %s',
    async (status) => {
      mock.setVersionStatus(status);
      const response = await getReview();
      expect(response.status).toBe(409);
      const problem = VersionChangedProblem.parse(await response.json());
      expect(problem.versionStatus).toBe(status);
      expect(problem.rowVersion).toBe(mock.rowVersion);
    },
  );

  it('answers 503 with Retry-After, and 500, on demand', async () => {
    mock.fail('unavailable', { retryAfterSeconds: 2 });
    const unavailable = await getReview();
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get('Retry-After')).toBe('2');

    mock.fail('serverError');
    expect((await getReview()).status).toBe(500);
  });

  it('fails only the number of calls it was told to, then answers normally', async () => {
    mock.fail('serverError', { times: 2 });
    expect((await getReview()).status).toBe(500);
    expect((await getReview()).status).toBe(500);
    expect((await getReview()).status).toBe(200);
    expect(mock.calls.getReview).toBe(3);
  });

  it('can lose the connection', async () => {
    mock.fail('network', { times: 1 });
    await expect(getReview()).rejects.toThrow();
  });
});

describe('POST approve: the order of checks', () => {
  it('401 comes first', async () => {
    mock.signOut();
    expect((await approve({}, { token: null })).status).toBe(401);
  });

  it('then 400 for the antiforgery token, even when the body is malformed too', async () => {
    const response = await approve({ nonsense: true }, { token: null });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ type: '/problems/antiforgery-token' });
  });

  it('then 400 for an invalid request: a missing rowVersion, an unknown field, a bad path id', async () => {
    const withoutRowVersion = Object.fromEntries(
      Object.entries(validApproval).filter(([key]) => key !== 'rowVersion'),
    );
    for (const bad of [withoutRowVersion, { ...validApproval, extra: 1 }]) {
      const response = await approve(bad);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ type: '/problems/invalid-request' });
    }
    const badPath = await approve(validApproval, {
      url: `/api/documents/${docId}/versions/123/approve`,
    });
    expect(badPath.status).toBe(400);
  });

  it('then 404 for a version that does not exist', async () => {
    const response = await approve(validApproval, {
      url: `/api/documents/${otherId}/versions/${verId}/approve`,
    });
    expect(response.status).toBe(404);
  });

  it('then 409 for a stale rowVersion, with the current one, before any 422', async () => {
    mock.changeRowVersion();
    const broken = { ...validApproval, rejected: reviewResponse.results.map((r) => r.id) };
    const response = await approve(broken);
    expect(response.status).toBe(409);
    expect(VersionChangedProblem.parse(await response.json())).toMatchObject({
      versionStatus: 'PendingReview',
      rowVersion: mock.rowVersion,
    });
  });

  it('then 409 for a version that is not PendingReview', async () => {
    mock.setVersionStatus('Superseded');
    const response = await approve({ ...validApproval, rowVersion: mock.rowVersion });
    expect(response.status).toBe(409);
    expect(VersionChangedProblem.parse(await response.json()).versionStatus).toBe('Superseded');
  });

  it('then 422 for a broken rule', async () => {
    const response = await approve({ ...validApproval, dismissed: [], entered: [] });
    expect(response.status).toBe(422);
    expect(await errorCodes(response)).toEqual(['unreadOpen /dismissed']);
  });
});

describe('POST approve: success and a second approval', () => {
  it('approves, moves the rowVersion, and answers 409 Approved the second time', async () => {
    const first = await approve(validApproval);
    expect(first.status).toBe(200);
    expect(ApproveResponse.parse(await first.json())).toEqual({
      docId,
      verId,
      status: 'Approved',
    });
    expect(mock.versionStatus).toBe('Approved');
    expect(mock.rowVersion).not.toBe(validApproval.rowVersion);

    // The same request again, as a retry after a lost response.
    const second = await approve(validApproval);
    expect(second.status).toBe(409);
    expect(VersionChangedProblem.parse(await second.json())).toMatchObject({
      versionStatus: 'Approved',
      rowVersion: mock.rowVersion,
    });

    // The read now answers 409 as well.
    expect((await getReview()).status).toBe(409);
  });

  it('writes nothing on a 422', async () => {
    const before = mock.rowVersion;
    const response = await approve({ ...validApproval, entered: [], dismissed: [] });
    expect(response.status).toBe(422);
    expect(mock.versionStatus).toBe('PendingReview');
    expect(mock.rowVersion).toBe(before);
  });

  it('answers 500 on demand, and the same request then goes through', async () => {
    mock.fail('serverError', { times: 1 });
    expect((await approve(validApproval)).status).toBe(500);
    expect((await approve(validApproval)).status).toBe(200);
  });
});

describe('POST approve: the 422 codes', () => {
  const [first, second] = reviewResponse.results;
  const everyId = reviewResponse.results.map((r) => r.id);
  const entered = validApproval.entered;

  it('noAcceptedResult: every result rejected and nothing entered', async () => {
    const response = await approve({
      ...validApproval,
      corrections: [],
      mappings: [],
      rejected: everyId,
      entered: [],
      dismissed: [0],
    });
    expect(await errorCodes(response)).toEqual(['noAcceptedResult /rejected']);
  });

  it('unreadOpen: a place that is neither entered nor dismissed', async () => {
    const response = await approve({ ...validApproval, entered: [], dismissed: [] });
    expect(await errorCodes(response)).toEqual(['unreadOpen /dismissed']);
  });

  it('invalidValue: a corrected value with text mixed into digits', async () => {
    const response = await approve({
      ...validApproval,
      corrections: [...validApproval.corrections, { resultId: second?.id, value: '12,5,3' }],
    });
    expect(await errorCodes(response)).toEqual(['invalidValue /corrections/1/value']);
  });

  it('accepts a decimal comma, a decimal dot, a sign and a printed word', async () => {
    for (const value of ['12,5', '12.5', '<0,5', 'nie wykryto']) {
      mock.reset();
      const response = await approve({
        ...validApproval,
        corrections: [...validApproval.corrections, { resultId: second?.id, value }],
      });
      expect(response.status, value).toBe(200);
    }
  });

  it('invalidValue: an entered value that is empty', async () => {
    const response = await approve({
      ...validApproval,
      entered: [{ ...entered[0], value: ' ' }],
    });
    // `value` has minLength 1 in the schema, but a blank text is still a rule error, not 400.
    expect(await errorCodes(response)).toEqual(['invalidValue /entered/0/value']);
  });

  it('resultUnknown and unreadUnknown: ids that are not in this version', async () => {
    const response = await approve({
      ...validApproval,
      rejected: [...validApproval.rejected, otherId],
      dismissed: [7],
    });
    expect(await errorCodes(response)).toEqual([
      'resultUnknown /rejected/1',
      'unreadUnknown /dismissed/0',
    ]);
  });

  it('mappingUnknown: a mapping that matches no accepted or entered result', async () => {
    const response = await approve({
      ...validApproval,
      mappings: [{ name: 'Nieznany', material: null, condition: null, parameter: 'X' }],
    });
    expect(await errorCodes(response)).toEqual(['mappingUnknown /mappings/0']);
  });

  it('mappingUnknown: a mapping of a rejected result', async () => {
    const response = await approve({
      ...validApproval,
      mappings: [
        { name: first?.name, material: first?.material, condition: null, parameter: 'FERR' },
      ],
    });
    expect(await errorCodes(response)).toEqual(['mappingUnknown /mappings/0']);
  });

  it('collectedAtMissing: an accepted result with no date and no correction giving one', async () => {
    const response = await approve({
      ...validApproval,
      corrections: [{ resultId: validApproval.corrections[0]?.resultId, unit: 'IU/ml' }],
    });
    expect(await errorCodes(response)).toEqual(['collectedAtMissing /corrections']);
  });

  it('duplicate: corrected and rejected, entered twice, entered and dismissed, a repeated mapping', async () => {
    const response = await approve({
      ...validApproval,
      corrections: [...validApproval.corrections, ...validApproval.corrections, { resultId: first?.id, unit: 'x' }],
      entered: [...entered, ...entered],
      dismissed: [0],
      mappings: [...validApproval.mappings, ...validApproval.mappings],
    });
    expect(await errorCodes(response)).toEqual([
      'duplicate /corrections/1',
      'duplicate /rejected/0',
      'duplicate /entered/1',
      'duplicate /dismissed/0',
      'duplicate /mappings/1',
    ]);
  });
});

describe('POST approve: more rules', () => {
  const [first, second] = reviewResponse.results;
  const body = (extra: object) => ({ ...validApproval, ...extra });

  it('duplicate: a result rejected twice', async () => {
    const response = await approve(body({ rejected: [first?.id, first?.id] }));
    expect(await errorCodes(response)).toEqual(['duplicate /rejected/1']);
  });

  it('invalidValue: an empty unit, and a range with a limit that is not a number', async () => {
    const range = { text: 'x', low: 'abc', high: null, kind: 'gt' };
    const response = await approve(
      body({
        corrections: [...validApproval.corrections, { resultId: second?.id, unit: ' ', range }],
      }),
    );
    expect(await errorCodes(response)).toEqual([
      'invalidValue /corrections/1/unit',
      'invalidValue /corrections/1/range',
    ]);
  });

  it('accepts a negative value', async () => {
    const corrections = [...validApproval.corrections, { resultId: second?.id, value: '-0,5' }];
    expect((await approve(body({ corrections }))).status).toBe(200);
  });
});

describe('POST approve: the pointers of a 400', () => {
  async function pointers(request: unknown) {
    const response = await approve(request);
    expect(response.status).toBe(400);
    const problem = (await response.json()) as { errors: { pointer: string }[] };
    return problem.errors.map((e) => e.pointer);
  }

  it('points at "" for a body that is not an object', async () => {
    expect(await pointers(null)).toEqual(['']);
  });

  it('points at an unknown field, and at a missing one', async () => {
    expect(await pointers({ ...validApproval, extra: 1 })).toEqual(['/extra']);
    expect(await pointers({ ...validApproval, rowVersion: undefined })).toEqual(['/rowVersion']);
  });

  it('points into an array for a nested error', async () => {
    expect(await pointers({ ...validApproval, rejected: ['not-an-id'] })).toEqual(['/rejected/0']);
  });
});

describe('the mock API', () => {
  it('fail with times 0 fails no call', async () => {
    mock.fail('serverError', { times: 0 });
    expect((await getReview()).status).toBe(200);
  });
});
