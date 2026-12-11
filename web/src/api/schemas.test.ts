import type { z } from 'zod';
import api from '../../../contracts/api.v1.openapi.json';
import type {
  DocumentList as DocumentListT,
  InvalidUploadProblem as InvalidUploadProblemT,
  LookupRequest as LookupRequestT,
  MeResponse as MeResponseT,
  ResultsResponse as ResultsResponseT,
} from './schemas';
import {
  AcceptedVersion,
  AntiforgeryProblem,
  ApproveRequest,
  ApproveResponse,
  ConsentRequest,
  ConsentRequiredProblem,
  ConsentResponse,
  DailyLimitProblem,
  DocumentItem,
  DocumentList,
  HealthResponse,
  ImportedVersion,
  InvalidApprovalProblem,
  InvalidConsentProblem,
  InvalidLookupProblem,
  InvalidRequestProblem,
  InvalidUploadProblem,
  LookupRequest,
  LookupResponse,
  MeResponse,
  PayloadTooLargeProblem,
  Problem,
  ResultsResponse,
  ReviewResponse,
  runtime,
  VersionChangedProblem,
  VersionInProgressProblem,
  strict,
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
  'me-signed-in': MeResponse,
  'me-consent-needed': MeResponse,
  'me-anonymous': MeResponse,
  'consent-request': ConsentRequest,
  'consent-response': ConsentResponse,
  'documents-response': DocumentList,
  'upload-accepted': AcceptedVersion,
  'upload-existing': ImportedVersion,
  'lookup-request': LookupRequest,
  'lookup-response': LookupResponse,
  'lookup-response-empty': LookupResponse,
  'results-response': ResultsResponse,
  'health-response': HealthResponse,
  'problem-consent-required': ConsentRequiredProblem,
  'problem-version-in-progress': VersionInProgressProblem,
  'problem-payload-too-large': PayloadTooLargeProblem,
  'problem-invalid-upload': InvalidUploadProblem,
  'problem-invalid-lookup': InvalidLookupProblem,
  'problem-invalid-consent': InvalidConsentProblem,
  'problem-daily-limit': DailyLimitProblem,
  'problem-unavailable': Problem,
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

describe('the schemas of the first import', () => {
  const get = <T>(name: string) => examples[`../../../contracts/examples/api.v1.${name}.json`] as T;

  it('refuses a token without a session, and a session without a token', () => {
    const anonymous = get<MeResponseT>('me-anonymous');
    expect(MeResponse.safeParse({ ...anonymous, antiforgeryToken: 'x' }).success).toBe(false);
    expect(
      MeResponse.safeParse({
        ...get<MeResponseT>('me-signed-in'),
        antiforgeryToken: null,
      }).success,
    ).toBe(false);
    expect(MeResponse.safeParse({ ...anonymous, consentRequired: true }).success).toBe(false);
  });

  it('refuses a failReason unless Failed, and regions unless Blocked', () => {
    const [uploaded, , blocked, failed] = get<DocumentListT>('documents-response').documents;
    expect(DocumentItem.safeParse({ ...uploaded, failReason: 'timeout' }).success).toBe(false);
    expect(DocumentItem.safeParse({ ...uploaded, regions: blocked?.regions }).success).toBe(false);
    expect(DocumentItem.safeParse({ ...failed, failReason: null }).success).toBe(false);
    expect(DocumentItem.safeParse({ ...blocked, regions: null }).success).toBe(false);
    expect(DocumentItem.safeParse({ ...blocked, regions: [] }).success).toBe(false);
  });

  it('refuses a text in a region, alone', () => {
    const blocked = get<DocumentListT>('documents-response').documents[2];
    const region = { ...blocked?.regions?.[0], text: 'x' };
    expect(DocumentItem.safeParse({ ...blocked, regions: [region] }).success).toBe(false);
  });

  it('allows at most 100 regions', () => {
    const blocked = get<DocumentListT>('documents-response').documents[2];
    const region = blocked?.regions?.[0];
    expect(DocumentItem.safeParse({ ...blocked, regions: Array(100).fill(region) }).success).toBe(
      true,
    );
    expect(DocumentItem.safeParse({ ...blocked, regions: Array(101).fill(region) }).success).toBe(
      false,
    );
  });

  it('wants the time of the last change in UTC', () => {
    const item = get<DocumentListT>('documents-response').documents[0];
    const at = (changedAt: string) => DocumentItem.safeParse({ ...item, changedAt }).success;
    expect(at('2026-12-10T08:41:05Z')).toBe(true);
    expect(at('2026-12-10T08:41:05+00:00')).toBe(true);
    expect(at('2026-12-10T09:41:05+01:00')).toBe(false);
  });

  it('refuses a hash that is not 64 lowercase hex characters', () => {
    const { originalSha256 } = get<LookupRequestT>('lookup-request');
    expect(LookupRequest.safeParse({ originalSha256: originalSha256.toUpperCase() }).success).toBe(
      false,
    );
    expect(LookupRequest.safeParse({ originalSha256: originalSha256.slice(1) }).success).toBe(
      false,
    );
    expect(LookupRequest.safeParse({}).success).toBe(false);
  });

  it('keeps the offset a result was stored with, and needs the date', () => {
    const example = get<ResultsResponseT>('results-response');
    expect(example.results[0]?.collectedAt).toBe('2026-04-10T07:25:00+02:00');
    const noDate = { results: [{ ...example.results[0], collectedAt: null }] };
    expect(ResultsResponse.safeParse(noDate).success).toBe(false);
  });

  it('names the rule of an upload and nothing else', () => {
    const example = get<InvalidUploadProblemT>('problem-invalid-upload');
    expect(
      InvalidUploadProblem.safeParse({
        ...example,
        rule: 'page 3 holds Jan Testowy',
      }).success,
    ).toBe(false);
    expect(InvalidUploadProblem.safeParse({ ...example, text: 'x' }).success).toBe(false);
  });
});

// Every enum of a zod schema is the enum of the OpenAPI file, so the two cannot drift.
describe('the zod enums equal the OpenAPI enums', () => {
  type Schema = { enum?: unknown[]; properties?: Record<string, Schema>; items?: Schema };
  const schemas = api.components.schemas as unknown as Record<string, Schema>;
  const at = (name: string, ...path: string[]) => {
    let node: Schema | undefined = schemas[name];
    for (const key of path) node = key === 'items' ? node?.items : node?.properties?.[key];
    return node?.enum ?? [];
  };

  it.each([
    ['UploadRule', strict.UploadRule.options, at('UploadRule')],
    ['FailReason', strict.FailReason.options, at('FailReason')],
    ['VersionStatus', strict.VersionStatus.options, at('VersionStatus')],
    ['BlockedRegion.rule', strict.BlockedRegion.shape.rule.options, at('BlockedRegion', 'rule')],
    [
      'ImportedVersion.status',
      strict.ImportedVersion.shape.status.options,
      at('ImportedVersion', 'status'),
    ],
    ['Range.kind', strict.Range.shape.kind.options, at('Range', 'kind')],
    [
      'ApprovalErrorCode',
      strict.ApprovalErrorCode.options,
      at('InvalidApprovalProblem', 'errors', 'items', 'code'),
    ],
  ])('%s', (_name, zodOptions, openApiOptions) => {
    expect(openApiOptions.length).toBeGreaterThan(0);
    expect([...zodOptions].sort()).toEqual([...openApiOptions].sort());
  });
});
