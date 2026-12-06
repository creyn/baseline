import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REVIEW_MAX_RETRIES, RETRY_DELAY_MS } from '../api/retry';
import type { VersionStatus } from '../api/schemas';
import { reviewResponse } from '../fixtures/reviewResponse';
import { t, type TextKey } from '../i18n';
import { mock } from '../mocks/mockApi';
import { renderWithClient } from '../test/renderWithClient';
import { ReviewScreen } from './ReviewScreen';

const { docId, verId } = reviewResponse;

function renderScreen() {
  renderWithClient(<ReviewScreen docId={docId} verId={verId} />);
}

const retryButton = () => screen.findByRole('button', { name: t('error.retry') });

// The tests below use the mock API (src/mocks) through MSW: the screen calls `fetch` as it would
// call the real API, and `mock` decides what the answer is.
describe('ReviewScreen: loading and success', () => {
  it('shows a loading state and no rows, then the results', async () => {
    renderScreen();
    expect(screen.getByRole('status')).toHaveTextContent(t('review.loading'));
    expect(screen.queryAllByRole('rowheader')).toHaveLength(0);

    expect(await screen.findByRole('heading', { name: t('review.title') })).toBeInTheDocument();
    expect(screen.getAllByRole('rowheader')).toHaveLength(reviewResponse.results.length);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('calls the review once, with the cookie only: no storage is touched', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    renderScreen();
    await screen.findByRole('heading', { name: t('review.title') });
    expect(mock.calls.getReview).toBe(1);
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
    setItem.mockRestore();
  });
});

describe('ReviewScreen: errors that are not retried by themselves', () => {
  async function expectError(text: TextKey) {
    expect(await screen.findByRole('alert')).toHaveTextContent(t(text));
    expect(await retryButton()).toBeInTheDocument();
    // One call only: the retry rule does not apply to this answer.
    expect(mock.calls.getReview).toBe(1);
  }

  it('401 has its own message', async () => {
    mock.signOut();
    renderScreen();
    await expectError('error.unauthorized');
  });

  it('404 has its own message', async () => {
    renderWithClient(<ReviewScreen docId="019ab3c4-0000-7000-8000-000000000999" verId={verId} />);
    await expectError('error.notFound');
  });

  it('a lost connection has its own message', async () => {
    mock.fail('network');
    renderScreen();
    await expectError('error.network');
  });

  it('the retry button reads the review again, and the data replaces the error', async () => {
    mock.signOut();
    renderScreen();
    await retryButton();

    mock.reset();
    fireEvent.click(await retryButton());
    expect(await screen.findByRole('heading', { name: t('review.title') })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

// A 500 or 503 is tried again by itself: 2 more tries, 3 in all. These tests use fake timers, so
// the waits (1 s, or the Retry-After of the answer) pass at once and can be measured exactly.
// `shouldAdvanceTime` lets real time move the clock too, so MSW and React still get their turn.
describe('ReviewScreen: retry after a 500 or 503', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function useFakeClock() {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  }

  it.each([
    ['serverError', 'error.serverError'],
    ['unavailable', 'error.unavailable'],
  ] as const)('%s: 3 tries in all, then its own message and the retry button', async (kind, text) => {
    useFakeClock();
    mock.fail(kind);
    renderScreen();

    // While the retries run the screen still says "loading", not "error".
    expect(await screen.findByRole('status')).toHaveTextContent(t('review.loading'));
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS * REVIEW_MAX_RETRIES + 500);

    expect(await screen.findByRole('alert')).toHaveTextContent(t(text));
    expect(mock.calls.getReview).toBe(REVIEW_MAX_RETRIES + 1);
    expect(await retryButton()).toBeInTheDocument();
  });

  it('shows the review when a retry succeeds', async () => {
    useFakeClock();
    mock.fail('serverError', { times: 2 });
    renderScreen();
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS * REVIEW_MAX_RETRIES + 500);

    expect(await screen.findByRole('heading', { name: t('review.title') })).toBeInTheDocument();
    expect(mock.calls.getReview).toBe(3);
  });

  it('waits for Retry-After before the next try', async () => {
    useFakeClock();
    mock.fail('unavailable', { retryAfterSeconds: 3 });
    renderScreen();

    await vi.waitFor(() => expect(mock.calls.getReview).toBe(1));
    // Longer than our own 1 s wait, shorter than the 3 s the server asked for: no new call yet.
    await vi.advanceTimersByTimeAsync(2500);
    expect(mock.calls.getReview).toBe(1);

    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(mock.calls.getReview).toBe(2));
  });

  it('the retry button starts a new round of tries', async () => {
    useFakeClock();
    mock.fail('unavailable', { retryAfterSeconds: 0, times: 3 });
    renderScreen();
    fireEvent.click(await retryButton());

    expect(await screen.findByRole('heading', { name: t('review.title') })).toBeInTheDocument();
    expect(mock.calls.getReview).toBe(4);
  });
});

// The screen spec, "A 409 shows the current state": the read side.
describe('ReviewScreen: a 409 on the read', () => {
  const cases: [VersionStatus, TextKey, boolean][] = [
    ['Approved', 'conflict.approved', false],
    ['Uploaded', 'conflict.uploaded', true],
    ['Blocked', 'conflict.nothingToReview', false],
    ['Failed', 'conflict.nothingToReview', false],
    ['Superseded', 'conflict.superseded', false],
    ['Archived', 'conflict.archived', false],
  ];

  it.each(cases)('%s', async (status, text, canRetry) => {
    mock.setVersionStatus(status);
    renderScreen();

    expect(await screen.findByText(t(text))).toBeInTheDocument();
    // No rows and no way to approve.
    expect(screen.queryAllByRole('rowheader')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: t('row.accept') })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Never retried by itself, and only "still processing" offers a new read.
    expect(mock.calls.getReview).toBe(1);
    const retry = screen.queryByRole('button', { name: t('error.retry') });
    if (canRetry) expect(retry).toBeInTheDocument();
    else expect(retry).not.toBeInTheDocument();
  });

  it('a retry after "still processing" shows the review once it is ready', async () => {
    mock.setVersionStatus('Uploaded');
    renderScreen();
    const retry = await retryButton();

    mock.setVersionStatus('PendingReview');
    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { name: t('review.title') })).toBeInTheDocument();
    expect(mock.calls.getReview).toBe(2);
  });
});
