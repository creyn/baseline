import type { VersionChangedProblem, VersionStatus } from '../api/schemas';
import { t, type TextKey } from '../i18n';

// A 409 on the read says the version is not waiting for review (screen spec, "A 409 shows the
// current state"). The screen acts on `versionStatus`. None of these states offers an approval.
export const CONFLICT_MESSAGE: Record<VersionStatus, TextKey> = {
  PendingReview: 'conflict.pendingReview',
  Approved: 'conflict.approved',
  Uploaded: 'conflict.uploaded',
  Blocked: 'conflict.nothingToReview',
  Failed: 'conflict.nothingToReview',
  Superseded: 'conflict.superseded',
  Archived: 'conflict.archived',
};

// Only these can change by themselves, so only these offer a new read.
const CAN_RETRY: VersionStatus[] = ['PendingReview', 'Uploaded'];

interface ReviewConflictProps {
  conflict: VersionChangedProblem;
  onRetry: () => void;
  /** The read runs, so its button is off. */
  retryDisabled?: boolean;
}

export function ReviewConflict({ conflict, onRetry, retryDisabled = false }: ReviewConflictProps) {
  const { versionStatus } = conflict;
  return (
    <div role="status">
      <p>{t(CONFLICT_MESSAGE[versionStatus])}</p>
      {CAN_RETRY.includes(versionStatus) && (
        <button type="button" disabled={retryDisabled} onClick={onRetry}>
          {t('error.retry')}
        </button>
      )}
    </div>
  );
}
