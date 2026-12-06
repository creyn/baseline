import type { ApiError, ApiErrorKind } from '../api/client';
import { t, type TextKey } from '../i18n';
import { ReviewConflict } from './ReviewConflict';

// One message of its own for each way the call can fail. A `Record` over the kinds makes
// TypeScript fail the build when a new kind has no message.
const MESSAGE: Record<ApiErrorKind, TextKey> = {
  badRequest: 'error.badRequest',
  unauthorized: 'error.unauthorized',
  notFound: 'error.notFound',
  serverError: 'error.serverError',
  unavailable: 'error.unavailable',
  network: 'error.network',
  unexpected: 'error.unexpected',
  // A 409 with a readable body goes to ReviewConflict; one without is "unexpected".
  conflict: 'error.unexpected',
};

interface ReviewErrorProps {
  error: ApiError;
  onRetry: () => void;
}

export function ReviewError({ error, onRetry }: ReviewErrorProps) {
  if (error.conflict) return <ReviewConflict conflict={error.conflict} onRetry={onRetry} />;
  return (
    <div role="alert">
      <p>{t(MESSAGE[error.kind])}</p>
      <button type="button" onClick={onRetry}>
        {t('error.retry')}
      </button>
    </div>
  );
}
