import { screen } from '@testing-library/react';
import { App } from './App';
import { reviewResponse } from './fixtures/reviewResponse';
import { t } from './i18n';
import { mock } from './mocks/mockApi';
import { renderWithClient } from './test/renderWithClient';

const { docId, verId } = reviewResponse;

describe('App', () => {
  it('opens the review of the version in the path', async () => {
    renderWithClient(<App pathname={`/documents/${docId}/versions/${verId}/review`} />);
    expect(screen.getByRole('heading', { name: t('app.name') })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: t('review.title') })).toBeInTheDocument();
    expect(mock.calls.getReview).toBe(1);
  });

  it.each([
    '/',
    '/documents',
    `/documents/${docId}/versions/${verId}`,
    '/documents/x/versions/y/review',
  ])(
    'shows "not found" for %s, and calls nothing',
    (pathname) => {
      renderWithClient(<App pathname={pathname} />);
      expect(screen.getByText(t('route.notFound'))).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: t('review.title') })).not.toBeInTheDocument();
      expect(mock.calls.getReview).toBe(0);
    },
  );
});
