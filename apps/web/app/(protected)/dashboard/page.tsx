'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { DashboardSummary, DeliveryActivity } from '@relayops/shared';
import { useWorkspace } from '../../../components/app-shell';
import { Icon } from '../../../components/identity';
import { api } from '../../../lib/api';
import { DeliveryRows } from '../../../components/delivery-activity';

export default function DashboardPage() {
  const { active } = useWorkspace();
  if (!active) return <p role="status">Opening workspace setup…</p>;
  return <Overview key={active.id} workspaceId={active.id} />;
}

function Overview({ workspaceId }: { workspaceId: string }) {
  const base = '/workspaces/' + workspaceId;
  const summary = useQuery({
    queryKey: ['dashboard', workspaceId],
    queryFn: () => api<DashboardSummary>(base + '/dashboard'),
    retry: false,
  });
  const latest = useQuery({
    queryKey: ['activity', workspaceId, 'latest'],
    queryFn: () => api<DeliveryActivity>(base + '/deliveries?limit=5'),
    retry: false,
  });
  const data = summary.data;
  const busy = summary.isFetching || latest.isFetching;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Overview</h1>
          <p className="muted text-sm mt-2">All-time workspace activity</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => {
              void summary.refetch();
              void latest.refetch();
            }}
          >
            <Icon name="retry" size={16} />
            {busy ? 'Refreshing…' : 'Refresh'}
          </button>
          <Link className="button primary" href="/endpoints">
            Endpoints <Icon name="arrow" size={16} />
          </Link>
        </div>
      </div>
      {summary.isPending ? (
        <p role="status">Loading workspace metrics…</p>
      ) : summary.isError ? (
        <p role="alert" className="error-box">
          {summary.error.message} Use Refresh to try again.
        </p>
      ) : (
        data && <Metrics data={data} />
      )}
      <section className="panel mt-5">
        <div className="section-title">
          <h2>Recent deliveries</h2>
          <Link className="accent text-sm" href="/deliveries">
            View all →
          </Link>
        </div>
        {latest.isPending ? (
          <p role="status">Loading deliveries…</p>
        ) : latest.isError ? (
          <p className="error-box" role="alert">
            {latest.error.message}
          </p>
        ) : latest.data.items.length ? (
          <DeliveryRows rows={latest.data.items} workspaceId={workspaceId} />
        ) : (
          <div className="blank">
            <Icon name="send" size={28} />
            <h3>No deliveries yet</h3>
            <p>Connect an active destination to receive new events when forwarding is enabled.</p>
            <Link className="accent" href="/endpoints">
              Manage endpoints →
            </Link>
          </div>
        )}
      </section>
    </>
  );
}

function Metrics({ data }: { data: DashboardSummary }) {
  const metrics = [
    ['inbox', 'Events received', data.receivedEvents, '/events'],
    ['check', 'Successful deliveries', data.successfulDeliveries, '/deliveries?filter=successful'],
    ['alert', 'Failed deliveries', data.failedDeliveries, '/failures'],
    ['clock', 'Pending jobs', data.pendingJobs, '/deliveries?filter=pending'],
  ] as const;
  const peak = Math.max(1, ...data.traffic.map((d) => d.count));
  const total = data.traffic.reduce((n, d) => n + d.count, 0);
  return (
    <>
      <div className="metrics">
        {metrics.map(([icon, title, count, href]) => (
          <Link className="panel metric" href={href} key={title}>
            <div className="section-title">
              <span>{title}</span>
              <Icon name={icon} />
            </div>
            <strong>{count.toLocaleString()}</strong>
          </Link>
        ))}
      </div>
      <div className="charts">
        <section className="panel">
          <div className="section-title">
            <h2>Incoming events</h2>
            <span className="muted text-xs">7 days · UTC</span>
          </div>
          <div className="traffic">
            {data.traffic.map(({ day, count }) => (
              <div className="bar-col" key={day}>
                <span
                  className="bar"
                  style={{ height: count ? Math.max(2, (100 * count) / peak) + '%' : 0 }}
                >
                  <b>{count.toLocaleString()}</b>
                </span>
                <time dateTime={day}>
                  {new Date(day).toLocaleDateString('en-US', {
                    day: 'numeric',
                    month: 'short',
                    timeZone: 'UTC',
                  })}
                </time>
              </div>
            ))}
          </div>
          <p className="muted text-xs">
            {total
              ? total.toLocaleString() + ' events received over the last seven days.'
              : 'No events received over the last seven days.'}
          </p>
        </section>
        <section className="panel">
          <h2>Delivery health</h2>
          <div className="rate">
            <span className="muted">Success rate</span>
            <strong>{data.successRate === null ? '—' : data.successRate.toFixed(1) + '%'}</strong>
          </div>
          <div className="meter">
            <div style={{ width: (data.successRate ?? 0) + '%' }} />
          </div>
          <p className="muted text-xs mb-6">
            {data.successRate === null
              ? 'No completed deliveries yet.'
              : 'Excludes pending and cancelled deliveries.'}
          </p>
          <div className="rate">
            <span className="muted">Avg. response time</span>
            <b>
              {data.averageResponseMs === null ? '—' : Math.round(data.averageResponseMs) + ' ms'}
            </b>
          </div>
          <Link href="/endpoints" className="rate">
            <span className="muted">Active endpoints</span>
            <b>{data.activeEndpoints.toLocaleString()}</b>
          </Link>
        </section>
      </div>
    </>
  );
}
