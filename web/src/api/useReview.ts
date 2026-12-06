import { useQuery } from '@tanstack/react-query';
import { getReview } from './client';
import { reviewRetryDelay, shouldRetryReview } from './retry';

// The query key names the data in the cache. A key that holds the ids keeps the reviews of two
// versions apart.
export const reviewQueryKey = (docId: string, verId: string) =>
  ['review', docId, verId] as const;

// Reads the version under review (GET .../review).
export function useReview(docId: string, verId: string) {
  return useQuery({
    queryKey: reviewQueryKey(docId, verId),
    // `signal` aborts the request when nobody needs the answer any more.
    queryFn: ({ signal }) => getReview(docId, verId, signal),
    retry: shouldRetryReview,
    retryDelay: reviewRetryDelay,
    // By default a query pauses while the browser is offline, so the screen would load forever.
    // 'always' makes it run, so offline gives the network error and its retry button.
    networkMode: 'always',
    // The user will edit this data (the form comes next), so it must not change under them.
    // Data that never goes stale is not read again by itself (focus, remount, reconnect).
    // A 409 reloads it on purpose.
    staleTime: Infinity,
  });
}
