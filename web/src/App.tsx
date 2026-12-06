import { ReviewScreen } from './components/ReviewScreen';
import { t } from './i18n';
import { parseReviewPath } from './route';

interface AppProps {
  /** The path of the page. The default is the real one; a test passes its own. */
  pathname?: string;
}

// One screen, so the "router" is a parse of the path: the review of one version, or "not found".
export function App({ pathname = window.location.pathname }: AppProps) {
  const route = parseReviewPath(pathname);
  return (
    <main>
      <h1>{t('app.name')}</h1>
      {route ? (
        <ReviewScreen docId={route.docId} verId={route.verId} />
      ) : (
        <p>{t('route.notFound')}</p>
      )}
    </main>
  );
}
