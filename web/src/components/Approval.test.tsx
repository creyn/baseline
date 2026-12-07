import { fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAntiforgeryToken } from '../api/client';
import { MAX_RETRY_AFTER_MS, RETRY_DELAY_MS } from '../api/retry';
import { reviewQueryKey } from '../api/useReview';
import { reviewResponse } from '../fixtures/reviewResponse';
import type { VersionStatus } from '../api/schemas';
import { t, type TextKey } from '../i18n';
import { mock } from '../mocks/mockApi';
import { server } from '../mocks/server';
import {
  approveButton,
  fieldOf,
  first,
  makeApprovable,
  placeButton,
  renderLoadedScreen,
  rowChoice,
  second,
  third,
  type,
} from '../test/reviewScreen';

const APPROVE_URL = '/api/documents/:docId/versions/:verId/approve';

function problemResponse(status: number, body: object) {
  return HttpResponse.json(body, {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });
}

describe('approval: the request', () => {
  it('sends the review as the contract says, with the antiforgery header, and shows "approved"', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await renderLoadedScreen();
    await makeApprovable();
    type(fieldOf(first.name, 'value'), '19,5');
    fireEvent.click(rowChoice('row.reject', second));

    fireEvent.click(approveButton());
    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();

    expect(mock.calls.approve).toBe(1);
    const [sent] = mock.approvals;
    expect(sent).toMatchObject({
      antiforgeryToken: getAntiforgeryToken(),
      credentials: 'same-origin',
    });
    expect(sent?.body).toEqual({
      rowVersion: mock.review.rowVersion,
      // Only the changed fields: the value of the first result, the date of the third.
      corrections: [
        { resultId: first.id, value: '19,5' },
        {
          resultId: third.id,
          collectedAt: expect.stringMatching(/^2026-04-10T07:25:00[+-]\d{2}:\d{2}$/),
          collectedHasTime: true,
        },
      ],
      rejected: [second.id],
      entered: [],
      dismissed: [0],
      mappings: [],
    });
    // No form, no rows, and nothing in the browser's storage.
    expect(screen.queryAllByRole('rowheader')).toHaveLength(0);
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
    setItem.mockRestore();
  });

  it('removes the review from the cache, without reading it again', async () => {
    const { client } = await renderLoadedScreen();
    await makeApprovable();

    fireEvent.click(approveButton());
    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();
    const key = reviewQueryKey(reviewResponse.docId, reviewResponse.verId);
    expect(client.getQueryState(key)).toBeUndefined();
    expect(mock.calls.getReview).toBe(1);
  });

  it('sends a result entered by hand with the ordinal of its place', async () => {
    await renderLoadedScreen();
    type(fieldOf(third.name, 'collectedAt'), '2026-04-10');
    fireEvent.click(placeButton('place.enter'));
    const subject = t('row.page', { page: 1 });
    type(fieldOf(subject, 'name'), 'Witamina D');
    type(fieldOf(subject, 'value'), '32.5');
    type(fieldOf(subject, 'unit'), 'ng/ml');
    type(fieldOf(subject, 'collectedAt'), '2026-04-10 07:25');
    await waitFor(() => expect(approveButton()).toBeEnabled());

    fireEvent.click(approveButton());
    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();

    const body = mock.approvals[0]?.body;
    expect(body?.dismissed).toEqual([]);
    expect(body?.entered).toEqual([
      {
        unreadOrdinal: 0,
        name: 'Witamina D',
        value: '32.5',
        unit: 'ng/ml',
        range: { text: null, low: null, high: null, kind: 'none' },
        collectedAt: expect.stringMatching(/^2026-04-10T07:25:00[+-]\d{2}:\d{2}$/),
        collectedHasTime: true,
      },
    ]);
  });

  it('a double click sends one request, and the button is off while it runs', async () => {
    mock.setDelay(100);
    await renderLoadedScreen();
    await makeApprovable();

    fireEvent.click(approveButton());
    fireEvent.click(screen.getByRole('button', { name: t('approve.pending') }));
    expect(screen.getByRole('button', { name: t('approve.pending') })).toBeDisabled();

    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();
    expect(mock.calls.approve).toBe(1);
  });
});

describe('approval: a 409', () => {
  it('Approved (in another tab, or a retry) shows the approved state, without an error', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    mock.setVersionStatus('Approved');

    fireEvent.click(approveButton());
    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('PendingReview reloads the review, keeps the changes and says the version changed', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    type(fieldOf(second.name, 'value'), '99');
    fireEvent.click(rowChoice('row.reject', first));
    // Changed meanwhile: the first result is gone, and the rowVersion is new.
    mock.review.results.shift();
    mock.changeRowVersion();
    const changedRowVersion = mock.rowVersion;

    fireEvent.click(approveButton());
    expect(await screen.findByText(t('approve.changed'))).toBeInTheDocument();
    await waitFor(() => expect(mock.calls.getReview).toBe(2));
    // The first result is gone from the page. The second keeps what was typed.
    await waitFor(() => expect(screen.queryAllByRole('rowheader')).toHaveLength(2));
    expect(fieldOf(second.name, 'value')).toHaveValue('99');
    expect(approveButton()).toBeEnabled();

    // The next approval carries the new rowVersion, and the vanished result is not in it.
    fireEvent.click(approveButton());
    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();
    const body = mock.approvals[1]?.body;
    expect(body?.rowVersion).toBe(changedRowVersion);
    expect(body?.rejected).toEqual([]);
    expect(body?.corrections).toContainEqual({ resultId: second.id, value: '99' });
  });

  const cases: [VersionStatus, TextKey][] = [
    ['Superseded', 'conflict.superseded'],
    ['Archived', 'conflict.archived'],
    ['Blocked', 'conflict.nothingToReview'],
    ['Failed', 'conflict.nothingToReview'],
    ['Uploaded', 'conflict.uploaded'],
  ];

  it.each(cases)('%s shows its message, and no approval is possible', async (status, text) => {
    await renderLoadedScreen();
    await makeApprovable();
    mock.setVersionStatus(status);

    fireEvent.click(approveButton());
    expect(await screen.findByText(t(text))).toBeInTheDocument();
    expect(screen.queryByText(t('approve.done'))).not.toBeInTheDocument();
    expect(approveButton()).toBeDisabled();
    // The form stays.
    expect(screen.getAllByRole('rowheader')).toHaveLength(3);
    expect(mock.calls.approve).toBe(1);
  });
});

describe('approval: a 409 Uploaded', () => {
  it('offers a new read, and the approval is possible again once the version is ready', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    mock.setVersionStatus('Uploaded');

    fireEvent.click(approveButton());
    expect(await screen.findByText(t('conflict.uploaded'))).toBeInTheDocument();
    expect(approveButton()).toBeDisabled();
    const reads = mock.calls.getReview;

    mock.setVersionStatus('PendingReview');
    fireEvent.click(await screen.findByRole('button', { name: t('error.retry') }));
    await waitFor(() => expect(mock.calls.getReview).toBe(reads + 1));
    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(screen.queryByText(t('conflict.uploaded'))).not.toBeInTheDocument();
    expect(screen.getAllByRole('rowheader')).toHaveLength(3);
  });
});

describe('approval: a 422', () => {
  it('shows the problem, puts the message next to its field and keeps the form', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    type(fieldOf(second.name, 'value'), '99');
    // The form refuses an invalid value itself, so the server's 422 is made up here.
    server.use(
      http.post(APPROVE_URL, () =>
        problemResponse(422, {
          type: '/problems/invalid-approval',
          title: 'The decision cannot be approved',
          status: 422,
          errors: [
            { pointer: '/corrections/0/value', code: 'invalidValue' },
            { pointer: '/rejected', code: 'noAcceptedResult' },
          ],
        }),
      ),
    );

    fireEvent.click(approveButton());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(t('approve.rejected'));
    expect(alert).toHaveTextContent(t('approve.codes.noAcceptedResult'));
    // Next to the field of the first correction (the second result, as the first has none).
    expect(fieldOf(second.name, 'value')).toBeInvalid();
    expect(fieldOf(second.name, 'value')).toHaveValue('99');
    expect(screen.queryByText(t('approve.done'))).not.toBeInTheDocument();
    // The message sits on the field, so the button stays off until the user changes the field.
    expect(approveButton()).toBeDisabled();
    type(fieldOf(second.name, 'value'), '98');
    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(fieldOf(second.name, 'value')).toBeValid();
  });
});

describe('approval: a 422 on a range', () => {
  it('a change in the row clears the message of the server, so the button turns on', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    type(fieldOf(first.name, 'rangeHigh'), '500');
    server.use(
      http.post(APPROVE_URL, () =>
        problemResponse(422, {
          type: '/problems/invalid-approval',
          title: 'The decision cannot be approved',
          status: 422,
          errors: [{ pointer: '/corrections/0/range', code: 'invalidValue' }],
        }),
      ),
    );

    fireEvent.click(approveButton());
    await screen.findByRole('alert');
    expect(fieldOf(first.name, 'rangeText')).toBeInvalid();
    expect(approveButton()).toBeDisabled();

    // The fix is in another field of the same row.
    type(fieldOf(first.name, 'rangeLow'), '31');
    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(fieldOf(first.name, 'rangeText')).toBeValid();
  });
});

describe('approval: a 500 or 503', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // The waits (1 s, or the Retry-After of the answer) pass at once with a fake clock.
  // `shouldAdvanceTime` lets real time move it too, so MSW and React still get their turn.
  async function openApprovable() {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderLoadedScreen();
    await makeApprovable();
  }

  it('one automatic retry after a 500 ends in "approved"', async () => {
    await openApprovable();
    mock.fail('serverError', { times: 1 });

    fireEvent.click(approveButton());
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS + 500);
    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();
    expect(mock.calls.approve).toBe(2);
  });

  it('waits for Retry-After before the retry of a 503', async () => {
    await openApprovable();
    mock.fail('unavailable', { times: 1, retryAfterSeconds: 3 });

    fireEvent.click(approveButton());
    await vi.waitFor(() => expect(mock.calls.approve).toBe(1));
    // Longer than our own 1 s wait, shorter than the 3 s the server asked for: no new call yet.
    await vi.advanceTimersByTimeAsync(2500);
    expect(mock.calls.approve).toBe(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();
    expect(mock.calls.approve).toBe(2);
  });

  it('when the retry fails too: a message and a retry button, and the form stays', async () => {
    await openApprovable();
    mock.fail('serverError', { times: 2 });

    fireEvent.click(approveButton());
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS + 500);
    expect(await screen.findByRole('alert')).toHaveTextContent(t('approve.failed'));
    expect(mock.calls.approve).toBe(2);
    expect(screen.queryByText(t('approve.done'))).not.toBeInTheDocument();
    expect(screen.getAllByRole('rowheader')).toHaveLength(3);

    // The button sends the same approval again, and now it works.
    fireEvent.click(screen.getByRole('button', { name: t('error.retry') }));
    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();
    expect(mock.calls.approve).toBe(3);
  });

  it('a Retry-After above the cap is not waited for: the message shows at once', async () => {
    await openApprovable();
    mock.fail('unavailable', { times: 1, retryAfterSeconds: MAX_RETRY_AFTER_MS / 1000 + 1 });

    fireEvent.click(approveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(t('error.unavailable'));
    expect(mock.calls.approve).toBe(1);
  });

  it('a 500 that wrote the result, then a retry that gets 409 Approved, shows "approved"', async () => {
    await openApprovable();
    // The first try is written, but its answer is a 500.
    server.use(
      http.post(
        APPROVE_URL,
        () => {
          mock.approve();
          return problemResponse(500, { type: 'about:blank', title: 'Server error', status: 500 });
        },
        { once: true },
      ),
    );

    fireEvent.click(approveButton());
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS + 500);
    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('approval: other failures', () => {
  it('a lost response gives a message and a retry button, and the retry ends in "approved"', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    // The server wrote the approval, but the answer never arrived.
    server.use(
      http.post(
        APPROVE_URL,
        () => {
          mock.approve();
          return HttpResponse.error();
        },
        { once: true },
      ),
    );

    fireEvent.click(approveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(t('approve.failed'));
    expect(screen.queryByText(t('approve.done'))).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: t('error.retry') }));
    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();
  });

  it('a refused antiforgery token has its own message, keeps the form and is not "approved"', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    server.use(
      http.post(APPROVE_URL, () =>
        problemResponse(400, {
          type: '/problems/antiforgery-token',
          title: 'The antiforgery token is missing or wrong',
          status: 400,
        }),
      ),
    );

    fireEvent.click(approveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(t('error.antiforgery'));
    expect(screen.queryByText(t('approve.done'))).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('error.retry') })).not.toBeInTheDocument();
    expect(screen.getAllByRole('rowheader')).toHaveLength(3);
  });

  it('a malformed request has its own message, without a retry button', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    server.use(
      http.post(APPROVE_URL, () =>
        problemResponse(400, {
          type: '/problems/invalid-request',
          title: 'The request is malformed',
          status: 400,
        }),
      ),
    );

    fireEvent.click(approveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(t('approve.invalid'));
    expect(screen.queryByRole('button', { name: t('error.retry') })).not.toBeInTheDocument();
  });

  it('the retry button sends one request on a double click, and is off for an invalid form', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    server.use(http.post(APPROVE_URL, () => HttpResponse.error(), { once: true }));
    fireEvent.click(approveButton());
    const retry = await screen.findByRole('button', { name: t('error.retry') });

    // An invalid field turns the retry off, as it does the approve button.
    type(fieldOf(first.name, 'value'), '12,5,3');
    await waitFor(() => expect(retry).toBeDisabled());
    type(fieldOf(first.name, 'value'), '12,5');
    await waitFor(() => expect(retry).toBeEnabled());

    mock.setDelay(100);
    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(await screen.findByText(t('approve.done'))).toBeInTheDocument();
    expect(mock.calls.approve).toBe(1);
  });

  it('without an antiforgery token the message says the app is not set up, with no retry', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    vi.stubEnv('DEV', false);
    try {
      fireEvent.click(approveButton());
      expect(await screen.findByRole('alert')).toHaveTextContent(t('error.configuration'));
    } finally {
      vi.unstubAllEnvs();
    }
    expect(screen.queryByRole('button', { name: t('error.retry') })).not.toBeInTheDocument();
    expect(screen.queryByText(t('approve.done'))).not.toBeInTheDocument();
    expect(mock.calls.approve).toBe(0);
  });

  it('401 says the session expired', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    mock.signOut();

    fireEvent.click(approveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(t('error.unauthorized'));
  });
});
