import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_RETRY_AFTER_MS, REVIEW_MAX_RETRIES, RETRY_DELAY_MS } from '../api/retry';
import type { VersionStatus } from '../api/schemas';
import { reviewResponse } from '../fixtures/reviewResponse';
import { t, type TextKey } from '../i18n';
import { mock } from '../mocks/mockApi';
import { server } from '../mocks/server';
import { renderWithClient } from '../test/renderWithClient';
import { rowChoice } from '../test/reviewScreen';
import { ReviewScreen } from './ReviewScreen';

const { docId, verId } = reviewResponse;

function renderScreen() {
  return renderWithClient(<ReviewScreen docId={docId} verId={verId} />);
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
    expect(screen.queryByText(t('review.loading'))).not.toBeInTheDocument();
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
  async function expectError(text: TextKey, withRetry: boolean) {
    expect(await screen.findByRole('alert')).toHaveTextContent(t(text));
    const retry = screen.queryByRole('button', { name: t('error.retry') });
    if (withRetry) expect(retry).toBeInTheDocument();
    else expect(retry).not.toBeInTheDocument();
    // One call only: the retry rule does not apply to this answer.
    expect(mock.calls.getReview).toBe(1);
  }

  it('401 has its own message and no retry button', async () => {
    mock.signOut();
    renderScreen();
    await expectError('error.unauthorized', false);
  });

  it('404 has its own message and no retry button', async () => {
    renderWithClient(<ReviewScreen docId="019ab3c4-0000-7000-8000-000000000999" verId={verId} />);
    await expectError('error.notFound', false);
  });

  it('a lost connection has its own message', async () => {
    mock.fail('network');
    renderScreen();
    await expectError('error.network', true);
  });

  it('the retry button reads the review again, and the data replaces the error', async () => {
    mock.fail('network', { times: 1 });
    renderScreen();
    await retryButton();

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
  ] as const)('%s: 3 tries, then its own message and the retry button', async (kind, text) => {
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

// A read that is answered with a problem that a new read would not change: no retry button.
describe('ReviewScreen: problems without a retry button', () => {
  const problems: [string, number, object, TextKey][] = [
    ['a malformed request', 400, { type: '/problems/invalid-request' }, 'error.badRequest'],
    ['the antiforgery problem', 400, { type: '/problems/antiforgery-token' }, 'error.antiforgery'],
    [
      'a 422',
      422,
      {
        type: '/problems/invalid-approval',
        errors: [{ pointer: '/rejected', code: 'noAcceptedResult' }],
      },
      'error.unexpected',
    ],
  ];

  it.each(problems)('%s shows its message and one call', async (_name, status, body, text) => {
    server.use(
      http.get('/api/documents/:docId/versions/:verId/review', () =>
        HttpResponse.json(
          { title: 'Problem', status, ...body },
          { status, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    );
    renderScreen();
    expect(await screen.findByRole('alert')).toHaveTextContent(t(text));
    expect(screen.queryByRole('button', { name: t('error.retry') })).not.toBeInTheDocument();
    expect(mock.calls.getReview).toBe(0); // the override answers, not the mock
  });
});

describe('ReviewScreen: more cases', () => {
  it('a Retry-After above the cap is not waited for: the message shows at once', async () => {
    mock.fail('unavailable', { retryAfterSeconds: MAX_RETRY_AFTER_MS / 1000 + 1 });
    renderScreen();
    expect(await screen.findByRole('alert')).toHaveTextContent(t('error.unavailable'));
    expect(await retryButton()).toBeInTheDocument();
    expect(mock.calls.getReview).toBe(1);
  });

  it('offline gives the network error, not endless loading', async () => {
    onlineManager.setOnline(false);
    try {
      mock.fail('network');
      renderScreen();
      expect(await screen.findByRole('alert')).toHaveTextContent(t('error.network'));
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('a 409 PendingReview on the read is a message with a retry button, not a reload', async () => {
    server.use(
      http.get('/api/documents/:docId/versions/:verId/review', () =>
        HttpResponse.json(
          {
            type: '/problems/version-changed',
            title: 'The version changed',
            status: 409,
            versionStatus: 'PendingReview',
            rowVersion: reviewResponse.rowVersion,
          },
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    );
    renderScreen();
    expect(await screen.findByText(t('conflict.pendingReview'))).toBeInTheDocument();
    expect(await retryButton()).toBeInTheDocument();
    expect(screen.queryAllByRole('rowheader')).toHaveLength(0);
  });

  it('keeps the page, with the error next to it, when a later read fails', async () => {
    const { client } = renderScreen();
    await screen.findByRole('heading', { name: t('review.title') });

    // Reject a row, so there is a change that must survive.
    const reject = rowChoice('row.reject', reviewResponse.results[0]!);
    fireEvent.click(reject);

    mock.signOut();
    await act(() => client.refetchQueries());

    expect(await screen.findByRole('alert')).toHaveTextContent(t('error.unauthorized'));
    expect(screen.getAllByRole('rowheader')).toHaveLength(reviewResponse.results.length);
    expect(reject).toBeChecked();
  });
});
