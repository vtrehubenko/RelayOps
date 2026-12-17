'use client';
import Link from 'next/link';
import { useWorkspace } from '../../../components/app-shell';
import { KeyManager, AlertSettings } from '../../../components/integration-settings';

export default function IntegrationsPage() {
  const { active } = useWorkspace();
  if (!active) return <p role="status">Opening workspace setup…</p>;
  const base = '/workspaces/' + active.id;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Integrations</h1>
          <p className="muted text-sm mt-2">
            Connect webhook sources and monitor delivery failures.
          </p>
        </div>
        <Link href="/endpoints" className="button primary">
          Manage endpoints →
        </Link>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {[
          [
            'GitHub',
            'Create a GitHub endpoint. Choose application/json and use the same secret in the repository webhook.',
          ],
          [
            'Stripe',
            'Create a Stripe endpoint with a temporary secret. Register its URL in Stripe, then replace the secret in RelayOps.',
          ],
          [
            'Generic',
            'Send a POST request to the ingestion URL. Use Idempotency-Key to deduplicate retries.',
          ],
        ].map(([title, description]) => (
          <section className="panel" key={title}>
            <h2>{title}</h2>
            <p className="muted mt-2 text-sm">{description}</p>
          </section>
        ))}
      </div>
      {active.role === 'OWNER' ? (
        <div className="charts items-start" key={active.id}>
          <KeyManager workspaceId={active.id} base={base} />
          <AlertSettings workspaceId={active.id} base={base} />
        </div>
      ) : (
        <p className="muted mt-6">
          Only workspace owners can manage API keys and notification settings.
        </p>
      )}
    </>
  );
}
