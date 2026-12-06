import { fireEvent, render, screen, within } from '@testing-library/react';
import { reviewResponse } from '../fixtures/reviewResponse';
import { t } from '../i18n';
import { ReviewPage } from './ReviewPage';

function rowOf(name: string): HTMLElement {
  const header = screen.getByRole('rowheader', { name: new RegExp(name) });
  const row = header.closest('tr');
  if (!row) throw new Error('No row for ' + name);
  return row;
}

function renderPage() {
  render(<ReviewPage review={reviewResponse} />);
}

function counts() {
  return {
    accepted: screen.getByTestId('accepted-count').textContent,
    rejected: screen.getByTestId('rejected-count').textContent,
  };
}

describe('ReviewPage', () => {
  it('shows a row for each result with its fields', () => {
    renderPage();
    expect(screen.getAllByRole('columnheader')).toHaveLength(8);
    expect(screen.getAllByRole('rowheader')).toHaveLength(reviewResponse.results.length);

    const row = within(rowOf('Żelazo'));
    expect(row.getByRole('cell', { name: '64' })).toBeInTheDocument();
    expect(row.getByRole('cell', { name: 'µg/dl' })).toBeInTheDocument();
    expect(row.getByRole('cell', { name: '65 - 175' })).toBeInTheDocument();
    expect(row.getByRole('cell', { name: t('flag.L') })).toBeInTheDocument();
    expect(row.getByText(`${t('row.page')} 1`)).toBeInTheDocument();
    expect(row.getByText('0.46')).toBeInTheDocument();
  });

  it('shows the computed flag only when it differs from the printed flag', () => {
    renderPage();
    // Printed flag empty, computed low: differs.
    expect(within(rowOf('Ferrytyna')).getByText(t('row.flagDiffers'))).toBeInTheDocument();
    // Printed and computed both low, and both empty: same.
    expect(within(rowOf('Żelazo')).queryByText(t('row.flagDiffers'))).not.toBeInTheDocument();
    expect(within(rowOf('Tyreotropina')).queryByText(t('row.flagDiffers'))).not.toBeInTheDocument();
  });

  it('marks a low-confidence row with text, and no other row', () => {
    renderPage();
    expect(within(rowOf('Tyreotropina')).getByText(t('row.lowConfidence'))).toBeInTheDocument();
    expect(screen.getAllByText(t('row.lowConfidence'))).toHaveLength(1);
  });

  it('starts with every row accepted', () => {
    renderPage();
    expect(counts()).toEqual({ accepted: '3', rejected: '0' });
    for (const result of reviewResponse.results) {
      expect(
        screen.getByRole('button', { name: `${t('row.accept')}: ${result.name}` }),
      ).toHaveAttribute('aria-pressed', 'true');
    }
  });

  it('rejects a row and accepts it again, with the counts and the state as text', () => {
    renderPage();
    const reject = screen.getByRole('button', { name: `${t('row.reject')}: Żelazo` });
    const accept = screen.getByRole('button', { name: `${t('row.accept')}: Żelazo` });

    fireEvent.click(reject);
    expect(counts()).toEqual({ accepted: '2', rejected: '1' });
    expect(reject).toHaveAttribute('aria-pressed', 'true');
    expect(accept).toHaveAttribute('aria-pressed', 'false');
    expect(within(rowOf('Żelazo')).getByText(t('row.rejected'))).toBeInTheDocument();
    expect(within(rowOf('Ferrytyna')).getByText(t('row.accepted'))).toBeInTheDocument();

    fireEvent.click(accept);
    expect(counts()).toEqual({ accepted: '3', rejected: '0' });
    expect(within(rowOf('Żelazo')).getByText(t('row.accepted'))).toBeInTheDocument();
  });

  it('lists the unread places with their page', () => {
    renderPage();
    const section = screen.getByRole('region', { name: t('review.unread') });
    const items = within(section).getAllByRole('listitem');
    expect(items).toHaveLength(reviewResponse.unread.length);
    expect(items[0]).toHaveTextContent(`${t('row.page')} 1`);
  });
});
