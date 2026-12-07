import type { ReviewResult } from '../api/schemas';
import { t } from '../i18n';
import { ResultRow } from './ResultRow';
import { DATE_HINT_ID } from './TextField';

interface ResultsTableProps {
  results: ReviewResult[];
}

export function ResultsTable({ results }: ResultsTableProps) {
  return (
    <table>
      <caption>{t('table.caption')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('table.name')}</th>
          <th scope="col">{t('table.value')}</th>
          <th scope="col">{t('table.unit')}</th>
          <th scope="col">{t('table.range')}</th>
          <th scope="col">{t('table.flag')}</th>
          <th scope="col">{t('table.computedFlag')}</th>
          <th scope="col">{t('table.source')}</th>
          <th scope="col">
            {t('table.collectedAt')}
            <p id={DATE_HINT_ID}>{t('form.dateHint')}</p>
          </th>
          <th scope="col">{t('table.decision')}</th>
        </tr>
      </thead>
      <tbody>
        {results.map((result) => (
          <ResultRow key={result.id} result={result} />
        ))}
      </tbody>
    </table>
  );
}
