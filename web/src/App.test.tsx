import { render, screen } from '@testing-library/react';
import { App } from './App';
import { t } from './i18n';

describe('App', () => {
  it('shows the app name and the review page', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: t('app.name') })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: t('review.title') })).toBeInTheDocument();
  });
});
