import { useQuery } from '@tanstack/react-query';
import { getReview } from './client';
import { reviewRetryDelay, shouldRetryReview } from './retry';

// The query key names the data in the cache. Two screens that use the same key share one fetch,
// and a key that holds the ids keeps the reviews of two versions apart.
export const reviewQueryKey = (docId: string, verId: string) =>
  ['review', docId, verId] as const;

// Reads the version under review (GET .../review). The result has `data`, `error`, `isPending`
// and `refetch`; the screen only switches on them.
export function useReview(docId: string, verId: string) {
  return useQuery({
    queryKey: reviewQueryKey(docId, verId),
    // `signal` aborts the request when nobody needs the answer any more.
    queryFn: ({ signal }) => getReview(docId, verId, signal),
    retry: shouldRetryReview,
    retryDelay: reviewRetryDelay,
    // The user will edit this data (the form comes next), so it must not change under them.
    // `staleTime: Infinity` says the data never goes stale, so it is not read again by itself,
    // and the window-focus refetch is off for the same reason. A 409 reloads it on purpose.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}
