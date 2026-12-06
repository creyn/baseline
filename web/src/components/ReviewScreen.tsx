import { useReview } from '../api/useReview';
import { t } from '../i18n';
import { ReviewError } from './ReviewError';
import { ReviewPage } from './ReviewPage';

interface ReviewScreenProps {
  docId: string;
  verId: string;
}

// Loads one review and shows the right state: loading, an error with a retry button, or the page.
// This component only decides which state to show; ReviewPage shows the results.
export function ReviewScreen({ docId, verId }: ReviewScreenProps) {
  const review = useReview(docId, verId);

  // `isPending`: there is no data yet. It stays true while the automatic retries run, so the
  // error appears only after the last try has failed.
  if (review.isPending) return <p role="status">{t('review.loading')}</p>;

  // `isError`: the last try failed. `review.error` is an ApiError (see api/queryClient.ts).
  // `refetch` starts the call again, with the retry rule again.
  if (review.isError) {
    return <ReviewError error={review.error} onRetry={() => void review.refetch()} />;
  }

  // Here TypeScript knows `data` is a ReviewResponse, not undefined.
  return <ReviewPage review={review.data} />;
}
