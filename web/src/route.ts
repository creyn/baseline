import { Uuidv7 } from './api/schemas';

export interface ReviewRoute {
  docId: string;
  verId: string;
}

// The UI has one screen, so a router library would be more than needed. The only route is
// /documents/{docId}/versions/{verId}/review. Any other path, or an id that is not a UUIDv7,
// gives null, and the app shows "not found" without calling the API.
export function parseReviewPath(pathname: string): ReviewRoute | null {
  const match = /^\/documents\/([^/]+)\/versions\/([^/]+)\/review\/?$/.exec(pathname);
  const docId = match?.[1];
  const verId = match?.[2];
  if (!docId || !verId) return null;
  if (!Uuidv7.safeParse(docId).success || !Uuidv7.safeParse(verId).success) return null;
  return { docId, verId };
}
