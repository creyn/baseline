import { parseReviewPath } from './route';

const docId = '019ab3c4-5d6e-7f80-9a1b-2c3d4e5f6a7b';
const verId = '019ab3c4-6e7f-7081-8b2c-3d4e5f6a7b8c';

describe('parseReviewPath', () => {
  it('reads the ids from the review path', () => {
    expect(parseReviewPath(`/documents/${docId}/versions/${verId}/review`)).toEqual({
      docId,
      verId,
    });
  });

  it('accepts a trailing slash', () => {
    expect(parseReviewPath(`/documents/${docId}/versions/${verId}/review/`)).toEqual({
      docId,
      verId,
    });
  });

  it.each([
    '/',
    '/documents',
    `/documents/${docId}`,
    `/documents/${docId}/versions/${verId}`,
    `/documents/${docId}/versions/${verId}/approve`,
    `/documents/${docId}/versions/${verId}/review/extra`,
    `/other/${docId}/versions/${verId}/review`,
  ])('gives null for %s', (path) => {
    expect(parseReviewPath(path)).toBeNull();
  });

  it('gives null for an id that is not a UUIDv7', () => {
    expect(parseReviewPath(`/documents/not-an-id/versions/${verId}/review`)).toBeNull();
    expect(parseReviewPath(`/documents/${docId}/versions/123/review`)).toBeNull();
  });
});
