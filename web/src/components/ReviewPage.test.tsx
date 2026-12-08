import { vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import type { ReviewResponse, ReviewResult } from '../api/schemas';
import { reviewResponse } from '../fixtures/reviewResponse';
import { t } from '../i18n';
import { renderWithClient } from '../test/renderWithClient';
import { rowChoice } from '../test/reviewScreen';
import { ReviewPage } from './ReviewPage';

const [differing, same, lowConfidence] = reviewResponse.results as [
  ReviewResult,
  ReviewResult,
  ReviewResult,
];

function rowOf(result: { name: string }): HTMLElement {
  const header = screen
    .getAllByRole('rowheader')
    .find((h) => h.textContent?.startsWith(result.name));
  const row = header?.closest('tr');
  if (!row) throw new Error('No row for ' + result.name);
  return row;
}

function renderPage(review: ReviewResponse = reviewResponse) {
  renderWithClient(<ReviewPage review={review} onReread={vi.fn()} />);
}

// The input of one field of a result, found by its label.
function fieldOf(result: { name: string }, field: string): HTMLElement {
  const name = t('field.withSubject', { field, subject: result.name });
  return within(rowOf(result)).getByRole('textbox', { name });
}

// The two counts are in one status region. Each is found by its text.
function counts() {
  const status = within(screen.getByRole('status'));
  const read = (key: 'counts.accepted' | 'counts.rejected') =>
    [0, 1, 2, 3].map((count) => t(key, { count })).find((text) => status.queryByText(text));
  return { accepted: read('counts.accepted'), rejected: read('counts.rejected') };
}

describe('ReviewPage', () => {
  it('shows a row for each result with its fields', () => {
    renderPage();
    expect(screen.getAllByRole('columnheader')).toHaveLength(9);
    expect(screen.getAllByRole('rowheader')).toHaveLength(reviewResponse.results.length);

    const row = within(rowOf(same));
    expect(fieldOf(same, t('field.value'))).toHaveValue(same.value);
    expect(fieldOf(same, t('field.unit'))).toHaveValue(same.unit);
    expect(fieldOf(same, t('field.rangeText'))).toHaveValue(same.range.text);
    expect(fieldOf(same, t('field.collectedAt'))).toHaveValue('2026-04-10 07:25');
    expect(row.getByRole('cell', { name: t('flag.L') })).toBeInTheDocument();
    expect(row.getByText(t('row.page', { page: same.page }))).toBeInTheDocument();
    expect(row.getByText(String(same.bbox.y))).toBeInTheDocument();
  });

  it('shows empty cells, and no word such as null, for a missing unit and flag', () => {
    const bare: ReviewResult = {
      ...differing,
      unit: null,
      flag: null,
      flagPrinted: null,
      computedFlag: null,
    };
    renderPage({ ...reviewResponse, results: [bare] });
    // The unit is an empty field. The cells of the printed and the computed flag are empty.
    expect(fieldOf(bare, t('field.unit'))).toHaveValue('');
    const cells = within(rowOf(bare)).getAllByRole('cell');
    // value, unit, range, printed flag, computed flag
    expect(cells[3]).toBeEmptyDOMElement();
    expect(cells[4]).toBeEmptyDOMElement();
    expect(screen.queryByText(/null/i)).not.toBeInTheDocument();
  });

  it('shows the computed flag only when it differs from the printed flag', () => {
    renderPage();
    // Printed flag empty, computed low: differs.
    expect(within(rowOf(differing)).getByText(t('row.flagDiffers'))).toBeInTheDocument();
    // Printed and computed both low, and both empty: same.
    expect(within(rowOf(same)).queryByText(t('row.flagDiffers'))).not.toBeInTheDocument();
    expect(within(rowOf(lowConfidence)).queryByText(t('row.flagDiffers'))).not.toBeInTheDocument();
  });

  it('marks a low-confidence row with text, and no other row', () => {
    renderPage();
    expect(within(rowOf(lowConfidence)).getByText(t('row.lowConfidence'))).toBeInTheDocument();
    expect(screen.getAllByText(t('row.lowConfidence'))).toHaveLength(1);
  });

  it('starts with every row accepted', () => {
    renderPage();
    expect(counts()).toEqual({
      accepted: t('counts.accepted', { count: 3 }),
      rejected: t('counts.rejected', { count: 0 }),
    });
    for (const result of reviewResponse.results) {
      expect(rowChoice('row.accept', result)).toBeChecked();
      expect(rowChoice('row.reject', result)).not.toBeChecked();
    }
  });

  it('rejects a row and accepts it again, with the counts and the state as text', () => {
    renderPage();
    const reject = rowChoice('row.reject', same);
    const accept = rowChoice('row.accept', same);

    fireEvent.click(reject);
    expect(counts()).toEqual({
      accepted: t('counts.accepted', { count: 2 }),
      rejected: t('counts.rejected', { count: 1 }),
    });
    expect(reject).toBeChecked();
    expect(accept).not.toBeChecked();
    expect(rowChoice('row.accept', differing)).toBeChecked();

    fireEvent.click(accept);
    expect(counts()).toEqual({
      accepted: t('counts.accepted', { count: 3 }),
      rejected: t('counts.rejected', { count: 0 }),
    });
    expect(accept).toBeChecked();
  });

  it('shows the name of each range field next to it, and ties it to the input', () => {
    renderPage();
    const row = within(rowOf(same));
    for (const field of ['rangeText', 'rangeLow', 'rangeHigh'] as const) {
      const label = row.getByText(t(`field.${field}`));
      const input = fieldOf(same, t(`field.${field}`));
      expect(label).toHaveAttribute('for', input.id);
    }
    expect(screen.getAllByText(t('field.rangeLow'))).toHaveLength(reviewResponse.results.length);
  });

  it('gives each row a group of two radios, named by the result', () => {
    renderPage();
    expect(screen.getAllByRole('group')).toHaveLength(reviewResponse.results.length);
    expect(screen.getAllByRole('radio')).toHaveLength(reviewResponse.results.length * 2);
  });

  it('lists the unread places with their page', () => {
    renderPage();
    const section = screen.getByRole('region', { name: t('review.unread') });
    const items = within(section).getAllByRole('listitem');
    expect(items).toHaveLength(reviewResponse.unread.length);
    const first = reviewResponse.unread[0];
    expect(items[0]).toHaveTextContent(t('row.page', { page: first?.page ?? 0 }));
  });
});
