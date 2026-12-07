import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApproveRequest, type InvalidApprovalProblem, type ReviewResult } from '../api/schemas';
import { reviewResponse } from '../fixtures/reviewResponse';
import { buildApproveRequest, serverFieldErrors } from './approveRequest';
import { formDefaults, rangeOf, rowDefaults, type FormValues } from './reviewForm';

const [first, second, third] = reviewResponse.results as [ReviewResult, ReviewResult, ReviewResult];

// The form as the review shows it, with the changes of one test applied.
function formWith(change: (values: FormValues) => void): FormValues {
  const values = structuredClone(formDefaults(reviewResponse));
  change(values);
  return values;
}

// A form that has the third result's missing date, and the unread place dismissed.
const dated = (values: FormValues) => {
  values.rows[third.id]!.collectedAt = '2026-04-10 07:25';
  values.places.p0!.state = 'dismissed';
};

describe('buildApproveRequest', () => {
  it('sends only the rowVersion, empty lists and the dismissed place when nothing changed', () => {
    const request = buildApproveRequest(reviewResponse, formWith(dated));
    expect(request.rowVersion).toBe(reviewResponse.rowVersion);
    expect(request.rejected).toEqual([]);
    expect(request.entered).toEqual([]);
    expect(request.dismissed).toEqual([0]);
    expect(request.mappings).toEqual([]);
    // The third result got a date, so it is the only correction.
    expect(request.corrections.map((c) => c.resultId)).toEqual([third.id]);
  });

  it('a correction has only the fields that changed, and the value as typed', () => {
    const request = buildApproveRequest(
      reviewResponse,
      formWith((values) => {
        dated(values);
        values.rows[first.id]!.value = '12,5';
        values.rows[second.id]!.unit = '';
      }),
    );
    expect(request.corrections).toContainEqual({ resultId: first.id, value: '12,5' });
    expect(request.corrections).toContainEqual({ resultId: second.id, unit: null });
  });

  it('a changed range sends the whole range, with the kind made from the limits', () => {
    const request = buildApproveRequest(
      reviewResponse,
      formWith((values) => {
        dated(values);
        values.rows[first.id]!.rangeHigh = '500';
      }),
    );
    expect(request.corrections).toContainEqual({
      resultId: first.id,
      range: { text: '30 - 400', low: '30', high: '500', kind: 'interval' },
    });
  });

  it('a rejected row is only in `rejected`, even when it was changed', () => {
    const request = buildApproveRequest(
      reviewResponse,
      formWith((values) => {
        dated(values);
        values.rows[first.id]!.decision = 'rejected';
        values.rows[first.id]!.value = '99';
      }),
    );
    expect(request.rejected).toEqual([first.id]);
    expect(request.corrections.map((c) => c.resultId)).not.toContain(first.id);
  });

  it('a result entered at a place carries the ordinal of the place', () => {
    const request = buildApproveRequest(
      reviewResponse,
      formWith((values) => {
        dated(values);
        Object.assign(values.places.p0!, {
          state: 'entered',
          name: 'Witamina D',
          value: '32,5',
          unit: 'ng/ml',
          rangeText: '30 - 100',
          rangeLow: '30',
          rangeHigh: '100',
          collectedAt: '2026-04-10 07:25',
        });
      }),
    );
    expect(request.dismissed).toEqual([]);
    expect(request.entered).toHaveLength(1);
    expect(request.entered[0]).toMatchObject({
      unreadOrdinal: 0,
      name: 'Witamina D',
      value: '32,5',
      unit: 'ng/ml',
      range: { text: '30 - 100', low: '30', high: '100', kind: 'interval' },
      collectedHasTime: true,
    });
  });

  it('is a request the contract accepts', () => {
    const request = buildApproveRequest(reviewResponse, formWith(dated));
    expect(ApproveRequest.safeParse(request).success).toBe(true);
  });
});

describe('rangeOf', () => {
  it.each([
    [['', '', ''], { text: null, low: null, high: null, kind: 'none' }],
    [['negatywny', '', ''], { text: 'negatywny', low: null, high: null, kind: 'text' }],
    [['< 190', '', '190'], { text: '< 190', low: null, high: '190', kind: 'lt' }],
    [['> 30', '30', ''], { text: '> 30', low: '30', high: null, kind: 'gt' }],
  ] as const)('%j', ([rangeText, rangeLow, rangeHigh], range) => {
    expect(rangeOf({ rangeText, rangeLow, rangeHigh })).toEqual(range);
  });
});

describe('rowDefaults', () => {
  it('shows the result as extracted: no unit becomes an empty text', () => {
    expect(rowDefaults({ ...first, unit: null }).unit).toBe('');
    expect(rowDefaults(first).value).toBe(first.value);
  });
});

describe('serverFieldErrors', () => {
  const request = ApproveRequest.parse({
    rowVersion: reviewResponse.rowVersion,
    corrections: [{ resultId: first.id, value: '12,5,3' }],
    rejected: [],
    entered: [
      {
        unreadOrdinal: 0,
        name: 'Witamina D',
        value: '1,2,3',
        unit: null,
        range: { text: null, low: null, high: null, kind: 'none' },
        collectedAt: '2026-04-10T07:25:00+02:00',
        collectedHasTime: true,
      },
    ],
    dismissed: [],
    mappings: [],
  });

  const problem = (...errors: InvalidApprovalProblem['errors']): InvalidApprovalProblem => ({
    type: '/problems/invalid-approval',
    title: 'The decision cannot be approved',
    status: 422,
    errors,
  });

  it('finds the row of a correction and the place of an entered result', () => {
    const errors = serverFieldErrors(
      problem(
        { pointer: '/corrections/0/value', code: 'invalidValue' },
        { pointer: '/entered/0/value', code: 'invalidValue' },
        { pointer: '/corrections/0/range', code: 'invalidValue' },
      ),
      request,
    );
    expect(errors).toEqual([
      { name: `rows.${first.id}.value`, code: 'invalidValue' },
      { name: 'places.p0.value', code: 'invalidValue' },
      { name: `rows.${first.id}.rangeText`, code: 'invalidValue' },
    ]);
  });

  it('gives no field to an error that names none', () => {
    const errors = serverFieldErrors(
      problem(
        { pointer: '/rejected', code: 'noAcceptedResult' },
        { pointer: '/dismissed', code: 'unreadOpen' },
        { pointer: '/corrections', code: 'collectedAtMissing' },
        { pointer: '/corrections/9/value', code: 'invalidValue' },
      ),
      request,
    );
    expect(errors).toEqual([]);
  });
});

describe('the offset of a date', () => {
  // The browser is in London, the documents come from Warsaw.
  const before = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'Europe/London';
  });
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });

  const dateOf = (request: ReturnType<typeof buildApproveRequest>, id: string) =>
    request.corrections.find((c) => c.resultId === id)?.collectedAt;

  it('a corrected date keeps the offset of the original, summer or winter', () => {
    const winter = structuredClone(reviewResponse);
    winter.results[1]!.collectedAt = '2026-01-10T07:25:00+01:00';
    const request = buildApproveRequest(
      winter,
      formWith((values) => {
        dated(values);
        values.rows[first.id]!.collectedAt = '11.04.2026 08:00';
        values.rows[second.id]!.collectedAt = '2026-01-11 08:00';
      }),
    );
    expect(dateOf(request, first.id)).toBe('2026-04-11T08:00:00+02:00');
    expect(dateOf(request, second.id)).toBe('2026-01-11T08:00:00+01:00');
  });

  it('the same date written another way is not a correction', () => {
    const request = buildApproveRequest(
      reviewResponse,
      formWith((values) => {
        dated(values);
        values.rows[first.id]!.collectedAt = '10.04.2026 07:25';
      }),
    );
    expect(request.corrections.map((c) => c.resultId)).toEqual([third.id]);
  });

  it('a result without a date, and an entered result, take the offset of the document', () => {
    const request = buildApproveRequest(
      reviewResponse,
      formWith((values) => {
        dated(values);
        Object.assign(values.places.p0!, {
          state: 'entered',
          name: 'Witamina D',
          value: '32',
          collectedAt: '2026-04-10 07:25',
        });
      }),
    );
    expect(dateOf(request, third.id)).toBe('2026-04-10T07:25:00+02:00');
    expect(request.entered[0]?.collectedAt).toBe('2026-04-10T07:25:00+02:00');
  });

  it('when no result has a date, the browser offset is used', () => {
    const undated = structuredClone(reviewResponse);
    for (const result of undated.results) result.collectedAt = null;
    const request = buildApproveRequest(
      undated,
      formWith((values) => {
        for (const id of Object.keys(values.rows)) values.rows[id]!.collectedAt = '2026-04-10 07:25';
        values.places.p0!.state = 'dismissed';
      }),
    );
    expect(dateOf(request, first.id)).toBe('2026-04-10T07:25:00+01:00');
  });
});
