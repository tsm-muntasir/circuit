import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <section className="panel" aria-labelledby="page-title">
      <h1 id="page-title" className="h4">
        Page not found
      </h1>
      <p>The page you asked for does not exist.</p>
      <Link to="/">Go to the dashboard</Link>
    </section>
  );
}
