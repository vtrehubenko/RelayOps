import Link from 'next/link';
import type { AnalyticsQuery, AnalyticsReport } from '@relayops/shared';
import { Icon } from '../identity';
import { Trends, percent } from './trends';

const duration = (ms: number | null) =>
  ms === null ? '—' : ms.toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' ms';

export function Report({ data, filters }: { data: AnalyticsReport; filters: AnalyticsQuery }) {
  const { totals, latency, httpErrors, endpoints } = data;
  const completed = totals.successful + totals.failed;
  if (!completed && !totals.events && !latency.samples && !httpErrors.length)
    return (
      <section className="empty-state">
        <h2>No activity in this range</h2>
        <p className="muted mt-2">Try a longer period or a different endpoint.</p>
      </section>
    );
  const metrics = [
    ['inbox', 'Events received', totals.events.toLocaleString()],
    ['check', 'Delivery success', percent(totals.successRate)],
    ['alert', 'Failed deliveries', totals.failed.toLocaleString()],
    ['clock', 'P95 response', duration(latency.p95Ms)],
  ] as const;
  return (
    <>
      <div className="metrics">
        {metrics.map(([icon, title, value]) => (
          <div className="panel metric" key={title}>
            <div className="section-title">
              <span>{title}</span>
              <Icon name={icon} />
            </div>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <Trends days={data.days} filters={filters} />
      <div className="charts">
        <section className="panel">
          <h2>Failure rate by endpoint</h2>
          <p className="text-xs muted mt-2">
            {completed.toLocaleString()} completed deliveries · Pending and cancelled deliveries
            excluded
          </p>
          {!endpoints.length ? (
            <p className="muted mt-5">No completed deliveries.</p>
          ) : (
            <ul className="report-list">
              {endpoints.map((row) => (
                <li key={row.endpointId}>
                  <div className="section-title">
                    <Link
                      className="break-all hover:underline"
                      href={'/endpoints/' + row.endpointId}
                    >
                      {row.name}
                    </Link>
                    <span>
                      {row.failed.toLocaleString()} /{' '}
                      {(row.successful + row.failed).toLocaleString()} failed ·{' '}
                      <b>{percent(row.failureRate)}</b>
                    </span>
                  </div>
                  <div className="report-track">
                    <span style={{ width: row.failureRate + '%' }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel">
          <h2>Response time</h2>
          <p className="muted text-xs mt-2">
            {latency.samples.toLocaleString()} measured HTTP responses, including retries
          </p>
          <dl className="mt-4 text-sm">
            {(
              [
                ['Average', latency.averageMs],
                ['P50 · Median', latency.p50Ms],
                ['P95', latency.p95Ms],
                ['P99', latency.p99Ms],
              ] as const
            ).map(([label, ms]) => (
              <div className="section-title py-2" key={label}>
                <dt className="muted">{label}</dt>
                <dd className="font-semibold tabular-nums">{duration(ms)}</dd>
              </div>
            ))}
          </dl>
          <h2 className="mt-6">Top HTTP errors</h2>
          {!httpErrors.length ? (
            <p className="muted mt-4 text-sm">No 4xx or 5xx responses.</p>
          ) : (
            <ol className="report-list">
              {httpErrors.map(({ statusCode, count }) => (
                <li key={statusCode}>
                  <div className="section-title">
                    <code>HTTP {statusCode}</code>
                    <span>
                      {count.toLocaleString()} {count === 1 ? 'attempt' : 'attempts'}
                    </span>
                  </div>
                  <div className="report-track">
                    <span
                      style={{
                        width: (100 * count) / httpErrors[0]!.count + '%',
                        background: 'var(--warn)',
                      }}
                    />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}
