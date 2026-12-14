import { NAV_ITEMS } from '../components/layout/navItems';

interface PlaceholderPageProps {
  path: string;
  summary: string;
}

/** Stand-in for a feature that is not built yet. Says so plainly and names the phase. */
export function PlaceholderPage({ path, summary }: PlaceholderPageProps) {
  const item = NAV_ITEMS.find((candidate) => candidate.path === path);
  return (
    <section className="panel" aria-labelledby="page-title">
      <h1 id="page-title" className="h4">
        {item?.label ?? 'Page'}
      </h1>
      <p className="mb-2">{summary}</p>
      <p className="text-secondary mb-0">Planned for {item?.plannedFor ?? 'a later phase'}.</p>
    </section>
  );
}
