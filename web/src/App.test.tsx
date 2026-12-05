import { render, screen } from '@testing-library/react';
import { App } from './App';
import { t } from './i18n';

describe('App', () => {
  it('shows the app name and the placeholder text from the locale file', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: t('app.name') })).toBeInTheDocument();
    expect(screen.getByText(t('app.placeholder'))).toBeInTheDocument();
  });
});
