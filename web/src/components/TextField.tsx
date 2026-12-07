import { useId } from 'react';
import { useFormContext } from 'react-hook-form';
import { t } from '../i18n';
import {
  MAX_LENGTH,
  type FieldKey,
  type FieldPath,
  type FormValues,
  type PlaceKey,
} from '../form/reviewForm';

interface TextFieldProps {
  /** The form path of the result: `rows.<resultId>` or `places.<placeKey>`. */
  prefix: `rows.${string}` | `places.${PlaceKey}`;
  field: FieldKey;
  /** Names the result in the accessible name, because a page has many of the same field. */
  subject: string;
  /** Shows the name of the field next to the input, where the column does not say it. */
  visibleLabel?: boolean;
}

// A text input of the review form, with the message of its error. `register` connects the input
// to the form: the input stays uncontrolled (the browser holds the text, and the form reads it
// when it needs it). Reading `formState` below subscribes this field to the errors of the form.
export function TextField({ prefix, field, subject, visibleLabel = false }: TextFieldProps) {
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const { register, getFieldState, formState } = useFormContext<FormValues>();
  // Only a place has a `name` field, and callers pass it only for a place.
  const name = `${prefix}.${field}` as FieldPath;
  const message = getFieldState(name, formState).error?.message;
  // The date has a format that cannot be guessed, so its hint is read with the field.
  const hasHint = field === 'collectedAt';
  const describedBy = [hasHint ? hintId : undefined, message === undefined ? undefined : errorId]
    .filter((id) => id !== undefined)
    .join(' ');

  return (
    <>
      {visibleLabel && <label htmlFor={inputId}>{t(`field.${field}`)}</label>}
      {hasHint && <p id={hintId}>{t('form.dateHint')}</p>}
      <input
        id={inputId}
        type="text"
        aria-label={t('field.withSubject', { field: t(`field.${field}`), subject })}
        aria-invalid={message !== undefined}
        aria-describedby={describedBy === '' ? undefined : describedBy}
        maxLength={MAX_LENGTH[field]}
        {...register(name)}
      />
      {message !== undefined && <p id={errorId}>{message}</p>}
    </>
  );
}
