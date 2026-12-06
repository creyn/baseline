import type { ReviewResult } from '../api/schemas';
import { t } from '../i18n';
import type { Decision } from './decision';
import { ResultRow } from './ResultRow';

interface ResultsTableProps {
  results: ReviewResult[];
  decisions: Record<string, Decision>;
  onDecide: (id: string, decision: Decision) => void;
}

export function ResultsTable({ results, decisions, onDecide }: ResultsTableProps) {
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
          <th scope="col">{t('table.decision')}</th>
        </tr>
      </thead>
      <tbody>
        {results.map((result) => (
          <ResultRow
            key={result.id}
            result={result}
            decision={decisions[result.id] ?? 'accepted'}
            onDecide={onDecide}
          />
        ))}
      </tbody>
    </table>
  );
}
