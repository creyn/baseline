import type { UnreadPlace } from '../api/types';
import { t } from '../i18n';

interface UnreadListProps {
  places: UnreadPlace[];
}

// Entering or dismissing a place comes with the correction form. No text of the model is shown.
export function UnreadList({ places }: UnreadListProps) {
  return (
    <section aria-labelledby="unread-heading">
      <h3 id="unread-heading">{t('review.unread')}</h3>
      {places.length === 0 ? (
        <p>{t('review.unreadNone')}</p>
      ) : (
        <>
          <p>{t('review.unreadHelp')}</p>
          <ul>
            {places.map((place) => (
              <li key={place.ordinal}>
                {t('row.page')} {place.page}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
