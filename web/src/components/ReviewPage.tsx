import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo } from 'react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { conflictStatusOf, failureOf } from '../api/client';
import type { ApproveRequest, ReviewResponse } from '../api/schemas';
import { useApprove } from '../api/useApprove';
import { reviewQueryKey } from '../api/useReview';
import { buildApproveRequest, serverFieldErrors } from '../form/approveRequest';
import {
  MAX_LENGTH,
  formDefaults,
  formSchemaOf,
  summarize,
  type FieldKey,
  type FieldPath,
  type FormValues,
} from '../form/reviewForm';
import { t } from '../i18n';
import { ApprovalFeedback } from './ApprovalFeedback';
import { DateHintContext } from './dateHint';
import { ResultsTable } from './ResultsTable';
import { UnreadList } from './UnreadList';

interface ReviewPageProps {
  review: ReviewResponse;
  /** A later read found the version in a status that cannot be approved (a 409). */
  readClosed?: boolean;
  /** The review is being read again, so the form is about to change under the user. */
  refetching?: boolean;
}

// The page of one version: the correction form and the approval.
export function ReviewPage({ review, readClosed = false, refetching = false }: ReviewPageProps) {
  const headingId = useId();
  // The one hint of the date format: the table renders it, the date fields of the table and of
  // the unread places read it.
  const dateHintId = useId();
  const approve = useApprove(review.docId, review.verId);
  const queryClient = useQueryClient();
  const approveStatus = conflictStatusOf(approve.error);

  // The zod schema checks the whole form. It is the resolver of `useForm`, which gives each error
  // to its field.
  const schema = useMemo(() => formSchemaOf(review), [review]);
  // `values` follows the review: when the review is read again (a 409), the form takes its new
  // values, but `keepDirtyValues` leaves every field the user changed as they typed it.
  const reviewValues = useMemo(() => formDefaults(review), [review]);
  // `useForm` holds the state of the form: the values, the errors and which fields the user
  // changed. `onChange` checks a field while the user types in it.
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: 'onChange',
    values: reviewValues,
    resetOptions: { keepDirtyValues: true },
  });

  // A message of the server sits on a field until the user changes the row or place it belongs to
  // (`range` marks only the text field, but the fix may be in a limit). `subscribe` runs its
  // callback on every change, outside the render, and returns the function that unsubscribes.
  useEffect(() => {
    return form.subscribe({
      formState: { values: true },
      callback: ({ name }) => {
        const [group, key] = name?.split('.') ?? [];
        if (!group || !key) return;
        for (const field of Object.keys(MAX_LENGTH) as FieldKey[]) {
          const path = `${group}.${key}.${field}` as FieldPath;
          if (form.getFieldState(path).error?.type === 'server') form.clearErrors(path);
        }
      },
    });
  }, [form]);
  // `useWatch` gives the values as they are now and renders the page when any of them changes:
  // the summary and the approve button follow every keystroke.
  const values = useWatch({ control: form.control }) as FormValues;
  const summary = summarize(review, values);
  // The same schema as the resolver, run on the current values, for the rules of the client. Not
  // `formState.isValid`: that is settled by an asynchronous check and lagged behind the typing.
  const fieldsValid = schema.safeParse(values).success;
  // A message of the server (a 422) sits on a field until the user changes that field. The schema
  // knows nothing of it, so the button reads the errors of the form.
  const hasFieldErrors = Object.keys(form.formState.errors).length > 0;
  const sending = form.formState.isSubmitting;

  if (approve.isSuccess || approveStatus === 'Approved') {
    return (
      <section aria-labelledby={headingId}>
        <h2 id={headingId}>{t('review.title')}</h2>
        <p role="status">{t('approve.done')}</p>
      </section>
    );
  }

  // Nothing is approved while the version cannot take it: another status on a later read or on
  // the approval itself (`PendingReview` is reloaded, so the user can approve again).
  const closed = readClosed || (approveStatus !== undefined && approveStatus !== 'PendingReview');
  const nothingToApprove = summary.accepted + summary.entered === 0;
  const canApprove =
    fieldsValid &&
    !hasFieldErrors &&
    !nothingToApprove &&
    summary.open === 0 &&
    !closed &&
    !refetching &&
    !sending;

  // `handleSubmit` runs the resolver first and calls us only with valid values. Both buttons rely
  // on `canApprove`, which includes `!sending` and `!refetching`. `isSubmitting` turns `sending`
  // on at the first click and keeps it on until the call ends, so a double click sends one request.
  const submit = form.handleSubmit(async (valid) => {
    const request = buildApproveRequest(review, valid);
    try {
      await approve.mutateAsync(request);
    } catch (error) {
      // The screen shows the error from the mutation state. Here only the fields are marked.
      showServerErrors(error, request);
    }
  });

  // The fields the server found wrong get their message next to them.
  function showServerErrors(error: unknown, request: ApproveRequest) {
    const failure = failureOf(error);
    if (failure.kind !== 'rejected') return;
    for (const { name, code } of serverFieldErrors(failure.problem, request)) {
      form.setError(name, { type: 'server', message: t(`approve.codes.${code}`) });
    }
  }

  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId}>{t('review.title')}</h2>
      {/* A polite live region: a screen reader says the new counts after each decision. */}
      <p role="status">
        <span>{t('counts.accepted', { count: summary.accepted })}</span>{' '}
        <span>{t('counts.rejected', { count: summary.rejected })}</span>
      </p>
      {/* `FormProvider` lets the rows and the places reach the form without passing it down. */}
      <FormProvider {...form}>
        <DateHintContext value={dateHintId}>
          <form onSubmit={submit} noValidate aria-labelledby={headingId}>
            <ResultsTable results={review.results} />
            <UnreadList places={review.unread} />
            {summary.open > 0 && <p>{t('place.openCount', { count: summary.open })}</p>}
            {nothingToApprove && <NothingToApprove />}
            <ApprovalFeedback
              error={approve.error}
              onRetry={() => void submit()}
              retryDisabled={!canApprove}
              onReread={() => {
                // Forget the 409, so the read decides whether the version can be approved now.
                approve.reset();
                void queryClient.refetchQueries({
                  queryKey: reviewQueryKey(review.docId, review.verId),
                });
              }}
            />
            <button type="submit" disabled={!canApprove}>
              {sending ? t('approve.pending') : t('approve.button')}
            </button>
          </form>
        </DateHintContext>
      </FormProvider>
    </section>
  );
}

// Every row is rejected and nothing is entered (ADR-0006, point 5). Deleting the document and
// reprocessing it come with the use cases U8 and U9, so the choices are shown but off.
function NothingToApprove() {
  return (
    <div role="status">
      <p>{t('approve.nothing')}</p>
      <button type="button" disabled>
        {t('approve.remove')}
      </button>
      <button type="button" disabled>
        {t('approve.reprocess')}
      </button>
    </div>
  );
}
