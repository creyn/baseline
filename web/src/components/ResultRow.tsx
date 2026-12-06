import type { Flag, ReviewResult } from '../api/schemas';
import { t } from '../i18n';
import type { Decision } from './decision';

function flagText(flag: Flag): string {
  return flag === null ? t('flag.none') : t(`flag.${flag}`);
}

interface ResultRowProps {
  result: ReviewResult;
  decision: Decision;
  onDecide: (id: string, decision: Decision) => void;
}

export function ResultRow({ result, decision, onDecide }: ResultRowProps) {
  const differs = result.flag !== result.computedFlag;
  const { bbox } = result;
  return (
    <tr>
      <th scope="row">
        {result.name}
        {result.lowConfidence && <p>{t('row.lowConfidence')}</p>}
      </th>
      <td>{result.value}</td>
      <td>{result.unit}</td>
      <td>{result.range.text}</td>
      <td>{result.flag === null ? null : flagText(result.flag)}</td>
      <td>
        {differs && (
          <>
            {flagText(result.computedFlag)}
            <p>{t('row.flagDiffers')}</p>
          </>
        )}
      </td>
      <td>
        <p>{t('row.page', { page: result.page })}</p>
        <dl>
          <dt>{t('row.boxX')}</dt>
          <dd>{bbox.x}</dd>
          <dt>{t('row.boxY')}</dt>
          <dd>{bbox.y}</dd>
          <dt>{t('row.boxW')}</dt>
          <dd>{bbox.w}</dd>
          <dt>{t('row.boxH')}</dt>
          <dd>{bbox.h}</dd>
        </dl>
      </td>
      <td>
        <p>{decision === 'accepted' ? t('row.accepted') : t('row.rejected')}</p>
        <button
          type="button"
          aria-pressed={decision === 'accepted'}
          aria-label={`${t('row.accept')}: ${result.name}`}
          onClick={() => onDecide(result.id, 'accepted')}
        >
          {t('row.accept')}
        </button>
        <button
          type="button"
          aria-pressed={decision === 'rejected'}
          aria-label={`${t('row.reject')}: ${result.name}`}
          onClick={() => onDecide(result.id, 'rejected')}
        >
          {t('row.reject')}
        </button>
      </td>
    </tr>
  );
}
