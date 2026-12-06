import type { z } from 'zod';
import {
  AntiforgeryProblem,
  ApproveRequest,
  ApproveResponse,
  InvalidApprovalProblem,
  InvalidRequestProblem,
  ReviewResponse,
  runtime,
  VersionChangedProblem,
} from './schemas';

// Every example of the contract, read from contracts/examples (Vite's import.meta.glob loads
// the files at test time, so a new example is picked up without changing this test).
const examples = import.meta.glob<unknown>('../../../contracts/examples/api.v1.*.json', {
  eager: true,
  import: 'default',
});

// The schema for each example, named as the OpenAPI schemas are.
const schemaOf: Record<string, z.ZodType> = {
  'review-response': ReviewResponse,
  'approve-request': ApproveRequest,
  'approve-response': ApproveResponse,
  'problem-antiforgery': AntiforgeryProblem,
  'problem-invalid-approval': InvalidApprovalProblem,
  'problem-invalid-request': InvalidRequestProblem,
  'problem-version-changed': VersionChangedProblem,
};

const cases = Object.entries(examples).map(([path, json]) => {
  const name = /api\.v1\.(.+)\.json$/.exec(path)?.[1] ?? path;
  return { name, json };
});

describe('the contract examples', () => {
  it('finds the examples', () => {
    expect(cases.length).toBe(Object.keys(schemaOf).length);
  });

  it.each(cases)('parses $name with its schema', ({ name, json }) => {
    const schema = schemaOf[name];
    // A new example without a schema here fails this test, so nothing is left unchecked.
    expect(schema, `no schema for api.v1.${name}.json`).toBeDefined();
    expect(schema?.safeParse(json).success).toBe(true);
  });
});

describe('the strict and the runtime schemas', () => {
  it('the runtime schema ignores an extra field, the strict one refuses it', () => {
    const example = examples['../../../contracts/examples/api.v1.review-response.json'];
    const withExtra = { ...(example as object), extra: 1 };
    expect(runtime.ReviewResponse.safeParse(withExtra).success).toBe(true);
    expect(ReviewResponse.safeParse(withExtra).success).toBe(false);
  });
});

describe('the schemas are strict', () => {
  it('refuse a field the contract does not list', () => {
    const example = examples['../../../contracts/examples/api.v1.approve-response.json'];
    expect(ApproveResponse.safeParse({ ...(example as object), extra: 1 }).success).toBe(false);
  });

  it('refuse an approval without a rowVersion', () => {
    const example = examples['../../../contracts/examples/api.v1.approve-request.json'] as Record<
      string,
      unknown
    >;
    const withoutRowVersion = Object.fromEntries(
      Object.entries(example).filter(([key]) => key !== 'rowVersion'),
    );
    expect(ApproveRequest.safeParse(withoutRowVersion).success).toBe(false);
  });

  it('refuse a review whose status is not PendingReview', () => {
    const example = examples['../../../contracts/examples/api.v1.review-response.json'];
    expect(ReviewResponse.safeParse({ ...(example as object), status: 'Approved' }).success).toBe(
      false,
    );
  });
});
