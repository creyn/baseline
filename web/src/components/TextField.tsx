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
  /** Names the result in the label, because a page has many of the same field. */
  subject: string;
}

// A text input of the review form, with the message of its error. `register` connects the input
// to the form: the input stays uncontrolled (the browser holds the text, and the form reads it
// when it needs it). Reading `formState` below subscribes this field to the errors of the form.
export function TextField({ prefix, field, subject }: TextFieldProps) {
  const errorId = useId();
  const { register, getFieldState, formState } = useFormContext<FormValues>();
  // Only a place has a `name` field, and callers pass it only for a place.
  const name = `${prefix}.${field}` as FieldPath;
  const message = getFieldState(name, formState).error?.message;

  return (
    <>
      <input
        type="text"
        aria-label={`${t(`field.${field}`)}: ${subject}`}
        aria-invalid={message !== undefined}
        aria-describedby={message === undefined ? undefined : errorId}
        maxLength={MAX_LENGTH[field]}
        {...register(name)}
      />
      {message !== undefined && <p id={errorId}>{message}</p>}
    </>
  );
}
