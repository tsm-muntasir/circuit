import { ApiStatusCard } from '../features/dashboard/ApiStatusCard';

export function DashboardPage() {
  return (
    <>
      <h1 className="h4 mb-3">Dashboard</h1>
      <div className="row g-3">
        <div className="col-12 col-lg-6">
          <ApiStatusCard />
        </div>
        <div className="col-12 col-lg-6">
          <section className="panel" aria-labelledby="getting-started-title">
            <h2 id="getting-started-title" className="h6 mb-2">
              Getting started
            </h2>
            <p className="text-secondary mb-0">
              The circuit designer, solvers, simulator and learning tools are built in the next
              phases. Quick actions, recent projects and progress widgets arrive with accounts in
              Phase 7.
            </p>
          </section>
        </div>
      </div>
    </>
  );
}
