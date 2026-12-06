import { useId } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import type { UnreadPlace } from '../api/schemas';
import type { FormValues, PlaceState } from '../form/reviewForm';
import { t } from '../i18n';
import { TextField } from './TextField';

interface UnreadListProps {
  places: UnreadPlace[];
}

// The places where a result could not be read (ADR-0018). Each is entered by hand or dismissed.
// No text of the model is shown.
export function UnreadList({ places }: UnreadListProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId}>{t('review.unread')}</h3>
      {places.length === 0 ? (
        <p>{t('review.unreadNone')}</p>
      ) : (
        <>
          <p>{t('review.unreadHelp')}</p>
          <ul>
            {places.map((place, index) => (
              <UnreadItem key={place.ordinal} place={place} index={index} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

interface UnreadItemProps {
  place: UnreadPlace;
  /** The position in `review.unread`, which is also its position in the form. */
  index: number;
}

function UnreadItem({ place, index }: UnreadItemProps) {
  const { control, setValue, trigger } = useFormContext<FormValues>();
  const prefix = `places.${index}` as const;
  const state = useWatch({ control, name: `${prefix}.state` });
  const subject = t('row.page', { page: place.page });

  function choose(next: PlaceState) {
    setValue(`${prefix}.state`, next, { shouldDirty: true });
    // The fields of a place are checked only while it is entered.
    void trigger(prefix);
  }

  return (
    <li>
      <p>{subject}</p>
      <p>{t(`place.${state ?? 'open'}`)}</p>
      {state === 'entered' && (
        <>
          <TextField prefix={prefix} field="name" subject={subject} />
          <TextField prefix={prefix} field="value" subject={subject} />
          <TextField prefix={prefix} field="unit" subject={subject} />
          <TextField prefix={prefix} field="rangeText" subject={subject} />
          <TextField prefix={prefix} field="rangeLow" subject={subject} />
          <TextField prefix={prefix} field="rangeHigh" subject={subject} />
          <TextField prefix={prefix} field="collectedAt" subject={subject} />
        </>
      )}
      {state === 'open' ? (
        <>
          <button type="button" onClick={() => choose('entered')}>
            {`${t('place.enter')}: ${subject}`}
          </button>
          <button type="button" onClick={() => choose('dismissed')}>
            {`${t('place.dismiss')}: ${subject}`}
          </button>
        </>
      ) : (
        <button type="button" onClick={() => choose('open')}>
          {`${t('place.reopen')}: ${subject}`}
        </button>
      )}
    </li>
  );
}
