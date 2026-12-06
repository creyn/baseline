import { failureOf, type ApiErrorKind } from '../api/client';
import { t, type TextKey } from '../i18n';
import { ReviewConflict } from './ReviewConflict';

// One message of its own for each way the call can fail. A `Record` over the kinds makes
// TypeScript fail the build when a new kind has no message. A 409 has its own component.
const MESSAGE: Record<Exclude<ApiErrorKind, 'conflict'>, TextKey> = {
  antiforgery: 'error.antiforgery',
  rejected: 'error.unexpected', // only an approval is answered with 422
  badRequest: 'error.badRequest',
  unauthorized: 'error.unauthorized',
  notFound: 'error.notFound',
  serverError: 'error.serverError',
  unavailable: 'error.unavailable',
  network: 'error.network',
  unexpected: 'error.unexpected',
};

// A new read would give the same answer, so these offer no retry button.
const NO_RETRY: ApiErrorKind[] = ['unauthorized', 'notFound'];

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
  return (
    <div role="alert">
      <p>{t(MESSAGE[failure.kind])}</p>
      {!NO_RETRY.includes(failure.kind) && (
        <button type="button" onClick={onRetry}>
          {t('error.retry')}
        </button>
      )}
    </div>
  );
}
