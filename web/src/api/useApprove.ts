import { useMutation, useQueryClient } from '@tanstack/react-query';
import { approveVersion, conflictStatusOf, type ApiError } from './client';
import { retryDelay, shouldRetryApproval } from './retry';
import type { ApproveRequest, ApproveResponse } from './schemas';
import { reviewQueryKey } from './useReview';

// Approves the version (POST .../approve). A mutation is a call that changes something on the
// server. Unlike a query it never runs by itself: `mutate(body)` starts it, and its result has
// `isPending`, `isSuccess`, `error` and `variables` (the body of the last call) for the screen.
export function useApprove(docId: string, verId: string) {
  const queryClient = useQueryClient();

  return useMutation<ApproveResponse, ApiError, ApproveRequest>({
    mutationFn: (body) => approveVersion(docId, verId, body),
    // One automatic retry after a 500 or 503. It is safe because the call is idempotent through
    // `rowVersion`: the retry writes once, or gets 409 `Approved`.
    retry: shouldRetryApproval,
    retryDelay,
    networkMode: 'always',
    onSuccess: () => {
      // The review in the cache is out of date now. Mark it stale without reading it again (a
      // new read would only answer 409 `Approved`), so a later visit loads it afresh.
      void queryClient.invalidateQueries({
        queryKey: reviewQueryKey(docId, verId),
        refetchType: 'none',
      });
    },
    onError: (error) => {
      // The version changed meanwhile and is still waiting for review: read it again. The
      // invalidated query refetches, so the page gets the new `rowVersion` and results.
      if (conflictStatusOf(error) === 'PendingReview') {
        void queryClient.invalidateQueries({ queryKey: reviewQueryKey(docId, verId) });
      }
    },
  });
}
