import { failureOf, type ApiError, type ApiErrorKind } from '../api/client';
import { t, type TextKey } from '../i18n';
import { ReviewConflict } from './ReviewConflict';

// The message of each failure that is not a 409 or a 422, and whether a retry can help.
// A `Record` over the kinds makes TypeScript fail the build when a new kind has no message.
const FAILURE: Record<
  Exclude<ApiErrorKind, 'conflict' | 'rejected'>,
  { text: TextKey; retry: boolean }
> = {
  serverError: { text: 'approve.failed', retry: true },
  unavailable: { text: 'error.unavailable', retry: true },
  network: { text: 'approve.failed', retry: true },
  unexpected: { text: 'approve.failed', retry: true },
  antiforgery: { text: 'error.antiforgery', retry: false },
  configuration: { text: 'error.configuration', retry: false },
  badRequest: { text: 'approve.invalid', retry: false },
  unauthorized: { text: 'error.unauthorized', retry: false },
  notFound: { text: 'error.notFound', retry: false },
};

interface ApprovalFeedbackProps {
  /** The error of the last approval, or null. An approval that ended `Approved` shows no error. */
  error: ApiError | null;
  /**
   * Submits the form again with its current values. The `rowVersion` makes that safe: the retry
   * writes once, or gets 409 `Approved`. If the first try had written and the user edited the
   * form since, those edits are lost, because the retry then only finds the version approved.
   */
  onRetry: () => void;
  /** The retry button is off while a call runs, and whenever the approve button is off. */
  retryDisabled: boolean;
  /** Reads the review again. Offered after a 409 `Uploaded`, which can change by itself. */
  onReread: () => void;
  /** The review is being read, so its button is off. */
  rereading: boolean;
}

// What the screen says after an approval that did not succeed.
export function ApprovalFeedback({
  error,
  onRetry,
  retryDisabled,
  onReread,
  rereading,
}: ApprovalFeedbackProps) {
  if (error === null) return null;
  const failure = failureOf(error);

  switch (failure.kind) {
    case 'conflict':
      // Still waiting for review: the review is read again, and the form keeps what the user
      // changed. Any other status closes the approval, and the read button follows the same rule
      // as on the read (a retry only where the status can change by itself).
      return failure.conflict.versionStatus === 'PendingReview' ? (
        <p role="status">{t('approve.changed')}</p>
      ) : (
        <ReviewConflict
          conflict={failure.conflict}
          onRetry={onReread}
          retryDisabled={rereading}
        />
      );
    case 'rejected':
      // The fields the server named show their own message too (next to the field).
      return (
        <div role="alert">
          <p>{t('approve.rejected')}</p>
          <ul>
            {failure.problem.errors.map(({ pointer, code }) => (
              <li key={pointer + code}>{t(`approve.codes.${code}`)}</li>
            ))}
          </ul>
        </div>
      );
    default: {
      const { text, retry } = FAILURE[failure.kind];
      return (
        <div role="alert">
          <p>{t(text)}</p>
          {retry && (
            <button type="button" disabled={retryDisabled} onClick={onRetry}>
              {t('error.retry')}
            </button>
          )}
        </div>
      );
    }
  }
}
