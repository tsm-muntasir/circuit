import { Link } from 'react-router';
import { useT } from '../i18n';

export function NotFoundPage() {
  const t = useT();
  return (
    <section className="panel" aria-labelledby="page-title">
      <h1 id="page-title" className="h4">
        {t('notFound.title')}
      </h1>
      <p>{t('notFound.body')}</p>
      <Link to="/">{t('notFound.home')}</Link>
    </section>
  );
}
