import { failureOf, type ApiErrorKind } from '../api/client';
import { t, type TextKey } from '../i18n';
import { ReviewConflict } from './ReviewConflict';

// The message of each way the read can fail, and whether a new read can help. A `Record` over the
// kinds makes TypeScript fail the build when a new kind has no decision. A 409 has its own
// component. A new read would give the same answer after a 400, 401 or 404 (and 422 and the
// antiforgery problem belong to an approval, so the read never gets them), so no retry button.
const FAILURE: Record<Exclude<ApiErrorKind, 'conflict'>, { text: TextKey; retry: boolean }> = {
  serverError: { text: 'error.serverError', retry: true },
  unavailable: { text: 'error.unavailable', retry: true },
  network: { text: 'error.network', retry: true },
  unexpected: { text: 'error.unexpected', retry: true },
  badRequest: { text: 'error.badRequest', retry: false },
  antiforgery: { text: 'error.antiforgery', retry: false },
  configuration: { text: 'error.configuration', retry: false },
  rejected: { text: 'error.unexpected', retry: false },
  unauthorized: { text: 'error.unauthorized', retry: false },
  notFound: { text: 'error.notFound', retry: false },
};

interface ReviewErrorProps {
  /** Whatever the query failed with. Anything that is not an ApiError shows as "unexpected". */
  error: unknown;
  onRetry: () => void;
}

export function ReviewError({ error, onRetry }: ReviewErrorProps) {
  const failure = failureOf(error);
  if (failure.kind === 'conflict') {
    return <ReviewConflict conflict={failure.conflict} onRetry={onRetry} />;
  }
  const { text, retry } = FAILURE[failure.kind];
  return (
    <div role="alert">
      <p>{t(text)}</p>
      {retry && (
        <button type="button" onClick={onRetry}>
          {t('error.retry')}
        </button>
      )}
    </div>
  );
}
