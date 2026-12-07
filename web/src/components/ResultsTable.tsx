import { useContext } from 'react';
import type { ReviewResult } from '../api/schemas';
import { t } from '../i18n';
import { DateHintContext } from './dateHint';
import { ResultRow } from './ResultRow';

interface ResultsTableProps {
  results: ReviewResult[];
}

export function ResultsTable({ results }: ResultsTableProps) {
  // The id of the hint of the date format comes from the page, which shares it with the places.
  const dateHintId = useContext(DateHintContext);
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
            <p id={dateHintId}>{t('form.dateHint')}</p>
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
