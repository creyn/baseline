// Types of the review response, written by hand from the schema names in
// contracts/api.v1.openapi.json. The zod schemas that check the real answers come with the
// data fetching; they must keep these names and shapes.

export type Flag = 'H' | 'L' | null;

export type VersionStatus =
  | 'Uploaded'
  | 'Blocked'
  | 'PendingReview'
  | 'Approved'
  | 'Archived'
  | 'Superseded'
  | 'Failed';

/** Fractions of the page from the top left. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Range {
  text: string | null;
  low: string | null;
  high: string | null;
  kind: 'interval' | 'lt' | 'gt' | 'text' | 'none';
}

export interface Suggestion {
  parameter: string;
  source: 'alias' | 'icd9' | 'similarName' | 'model';
}

export interface ReviewResult {
  id: string;
  page: number;
  pageSha: string;
  bbox: Box;
  name: string;
  value: string;
  unit: string | null;
  range: Range;
  flagPrinted: string | null;
  /** The laboratory's flag. */
  flag: Flag;
  /** Computed by code from the value and the range. */
  computedFlag: Flag;
  material: string | null;
  condition: string | null;
  collectedAt: string | null;
  collectedHasTime: boolean;
  lowConfidence: boolean;
  suggestion: Suggestion | null;
}

export type UnreadField = 'name' | 'value' | 'unit' | 'range' | 'other';

/** A place where a result could not be read (ADR-0018). */
export interface UnreadPlace {
  ordinal: number;
  page: number;
  bbox: Box | null;
  fields: UnreadField[];
}

export interface ReviewResponse {
  docId: string;
  verId: string;
  status: 'PendingReview';
  rowVersion: string;
  results: ReviewResult[];
  unread: UnreadPlace[];
}
