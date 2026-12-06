import { useReview } from '../api/useReview';
import { t } from '../i18n';
import { ReviewError } from './ReviewError';
import { ReviewPage } from './ReviewPage';

interface ReviewScreenProps {
  docId: string;
  verId: string;
}

// Loads one review and shows the right state: loading, an error with a retry button, or the page.
export function ReviewScreen({ docId, verId }: ReviewScreenProps) {
  const review = useReview(docId, verId);
  const retry = () => void review.refetch();

  // Data comes first: when a later read fails, the page stays mounted with the error next to it,
  // so what the user has changed in it is not lost.
  if (review.data) {
    return (
      <>
        {review.isError && <ReviewError error={review.error} onRetry={retry} />}
        <ReviewPage review={review.data} />
      </>
    );
  }

  // `isPending`: no data yet. It stays true while the automatic retries run, so the error
  // appears only after the last try has failed.
  if (review.isPending) return <p role="status">{t('review.loading')}</p>;

  return <ReviewError error={review.error} onRetry={retry} />;
}
