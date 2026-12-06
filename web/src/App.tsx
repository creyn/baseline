import { ReviewPage } from './components/ReviewPage';
import { reviewResponse } from './fixtures/reviewResponse';
import { t } from './i18n';

export function App() {
  return (
    <main>
      <h1>{t('app.name')}</h1>
      <ReviewPage review={reviewResponse} />
    </main>
  );
}
