import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReviewResult } from '../api/schemas';
import { ReviewScreen } from '../components/ReviewScreen';
import type { FieldKey } from '../form/reviewForm';
import { reviewResponse } from '../fixtures/reviewResponse';
import { t } from '../i18n';
import { renderWithClient } from './renderWithClient';

// Helpers for the tests of the review screen with its form. The example review has three
// results (the third has no date) and one unread place, so it cannot be approved as it is.
export const [first, second, third] = reviewResponse.results as [
  ReviewResult,
  ReviewResult,
  ReviewResult,
];

export async function renderLoadedScreen() {
  const rendered = renderWithClient(
    <ReviewScreen docId={reviewResponse.docId} verId={reviewResponse.verId} />,
  );
  await screen.findByRole('heading', { name: t('review.title') });
  return rendered;
}

/** The input of one field of a result (or of a place, by its subject text). */
export function fieldOf(subject: string, field: FieldKey): HTMLInputElement {
  return screen.getByRole('textbox', {
    name: t('field.withSubject', { field: t(`field.${field}`), subject }),
  });
}

export function type(input: HTMLElement, text: string) {
  fireEvent.change(input, { target: { value: text } });
}

export const approveButton = () => screen.getByRole('button', { name: t('approve.button') });

export const placeSubject = t('row.page', { page: reviewResponse.unread[0]?.page ?? 1 });

export const placeButton = (key: 'place.enter' | 'place.dismiss' | 'place.reopen') =>
  screen.getByRole('button', { name: t(key, { subject: placeSubject }) });

/** The radio that accepts or rejects one row. */
export const rowChoice = (key: 'row.accept' | 'row.reject', result: ReviewResult) =>
  within(screen.getByRole('group', { name: t('row.decisionOf', { name: result.name }) })).getByRole(
    'radio',
    { name: t(key) },
  );

/** Fills the date the third result lacks and dismisses the one open place. */
export async function makeApprovable() {
  type(fieldOf(third.name, 'collectedAt'), '2026-04-10 07:25');
  fireEvent.click(placeButton('place.dismiss'));
  await waitFor(() => expect(approveButton()).toBeEnabled());
}

