import { useState } from 'react';
import type { ReviewResponse } from '../api/types';
import { t } from '../i18n';
import type { Decision } from './decision';
import { ResultsTable } from './ResultsTable';
import { UnreadList } from './UnreadList';

interface ReviewPageProps {
  review: ReviewResponse;
}

// The page of one version. The decision of each row lives here, keyed by result id.
// Every row starts accepted (review-screen spec).
export function ReviewPage({ review }: ReviewPageProps) {
  const [decisions, setDecisions] = useState<Record<string, Decision>>(() =>
    Object.fromEntries(review.results.map((r) => [r.id, 'accepted' as const])),
  );

  function decide(id: string, decision: Decision) {
    setDecisions((current) => ({ ...current, [id]: decision }));
  }

  const rejected = review.results.filter((r) => decisions[r.id] === 'rejected').length;
  const accepted = review.results.length - rejected;

  return (
    <section aria-labelledby="review-heading">
      <h2 id="review-heading">{t('review.title')}</h2>
      <p>
        {t('counts.accepted')}: <span data-testid="accepted-count">{accepted}</span>
        {' · '}
        {t('counts.rejected')}: <span data-testid="rejected-count">{rejected}</span>
      </p>
      <ResultsTable results={review.results} decisions={decisions} onDecide={decide} />
      <UnreadList places={review.unread} />
    </section>
  );
}
