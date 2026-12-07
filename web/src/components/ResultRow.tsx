import { useFormContext, useWatch } from 'react-hook-form';
import type { Flag, ReviewResult } from '../api/schemas';
import type { Decision, FormValues } from '../form/reviewForm';
import { t } from '../i18n';
import { TextField } from './TextField';

function flagText(flag: Flag): string {
  return flag === null ? t('flag.none') : t(`flag.${flag}`);
}

const DECISIONS: { decision: Decision; label: 'row.accept' | 'row.reject' }[] = [
  { decision: 'accepted', label: 'row.accept' },
  { decision: 'rejected', label: 'row.reject' },
];

interface ResultRowProps {
  result: ReviewResult;
}

// One row of the review: the printed result, and the fields the user can correct.
export function ResultRow({ result }: ResultRowProps) {
  const { control, setValue, trigger } = useFormContext<FormValues>();
  const prefix = `rows.${result.id}` as const;
  // `useWatch` subscribes this row to its own values.
  const row = useWatch({ control, name: prefix });
  const differs = result.flag !== result.computedFlag;
  const { bbox } = result;

  function decide(decision: Decision) {
    // The radios are not registered inputs, so the form is told the new value by hand. `shouldDirty`
    // marks it as the user's change (a reload of the review keeps it). The decision decides
    // whether the other fields are checked, so the whole row is validated again.
    setValue(`${prefix}.decision`, decision, { shouldDirty: true });
    void trigger(prefix);
  }

  return (
    <tr>
      <th scope="row">
        {result.name}
        {result.lowConfidence && <p>{t('row.lowConfidence')}</p>}
      </th>
      <td>
        <TextField prefix={prefix} field="value" subject={result.name} />
      </td>
      <td>
        <TextField prefix={prefix} field="unit" subject={result.name} />
      </td>
      <td>
        <TextField prefix={prefix} field="rangeText" subject={result.name} visibleLabel />
        <TextField prefix={prefix} field="rangeLow" subject={result.name} visibleLabel />
        <TextField prefix={prefix} field="rangeHigh" subject={result.name} visibleLabel />
      </td>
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
        <TextField prefix={prefix} field="collectedAt" subject={result.name} />
        {row?.decision === 'accepted' && row.collectedAt === '' && <p>{t('form.dateNeeded')}</p>}
      </td>
      <td>
        {/* Two radios, so the screen reader says which is chosen and that only one can be. */}
        <fieldset>
          <legend>{t('row.decisionOf', { name: result.name })}</legend>
          {DECISIONS.map(({ decision, label }) => (
            <label key={decision}>
              <input
                type="radio"
                name={`decision-${result.id}`}
                checked={(row?.decision ?? 'accepted') === decision}
                onChange={() => decide(decision)}
              />
              {t(label)}
            </label>
          ))}
        </fieldset>
      </td>
    </tr>
  );
}
