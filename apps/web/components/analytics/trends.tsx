import { useState } from 'react';
import type { AnalyticsDay, AnalyticsQuery } from '@relayops/shared';

export const percent = (value: number | null) => (value === null ? '—' : value.toFixed(1) + '%');

function exportCsv(days: AnalyticsDay[]) {
  const csv = [
    'utc_day,events,successful_deliveries,failed_deliveries,success_percent',
    ...days.map(({ day, events, successful, failed, successRate }) =>
      [day, events, successful, failed, successRate?.toFixed(2)].join(','),
    ),
  ].join('\r\n');
  return 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
}

export function Trends({ days, filters }: { days: AnalyticsDay[]; filters: AnalyticsQuery }) {
  const [selected, select] = useState(days.length - 1);
  const current = days[selected];
  if (!current) return null;
  const peak = Math.max(...days.map((row) => row.events));
  function point(event: { currentTarget: HTMLElement; clientX: number }) {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width)
      select(
        Math.max(
          0,
          Math.min(
            days.length - 1,
            Math.floor(((event.clientX - box.left) * days.length) / box.width),
          ),
        ),
      );
  }
  const summary =
    current.day +
    ' · ' +
    current.events.toLocaleString() +
    ' events · ' +
    current.successful.toLocaleString() +
    ' successful · ' +
    current.failed.toLocaleString() +
    ' failed · ' +
    (current.successRate === null
      ? 'No completed deliveries'
      : percent(current.successRate) + ' success');
  return (
    <section className="panel mt-5">
      <div className="section-title">
        <h2>Daily trends</h2>
        <a
          className="accent text-sm"
          download={
            ['relayops', filters.endpointId, filters.from, filters.to].filter(Boolean).join('-') +
            '.csv'
          }
          href={exportCsv(days)}
        >
          Download CSV ↓
        </a>
      </div>
      <div
        className="report-plots"
        role="slider"
        aria-label="Inspect UTC day"
        aria-valuemin={1}
        aria-valuemax={days.length}
        aria-valuenow={selected + 1}
        aria-valuetext={summary}
        tabIndex={0}
        onKeyDown={(e) => {
          const positions: Record<string, number> = {
            ArrowLeft: selected - 1,
            ArrowDown: selected - 1,
            ArrowRight: selected + 1,
            ArrowUp: selected + 1,
            Home: 0,
            End: days.length - 1,
          };
          const next = positions[e.key];
          if (typeof next === 'number') {
            e.preventDefault();
            select(Math.max(0, Math.min(days.length - 1, next)));
          }
        }}
        onPointerMove={point}
        onClick={point}
      >
        <div className="section-title text-sm">
          <b>Incoming events</b>
          <span className="muted text-xs">Peak {peak.toLocaleString()}</span>
        </div>
        <div className="report-plot">
          {days.map((row, i) => (
            <div key={row.day} data-selected={i === selected}>
              <span
                style={{ height: row.events ? Math.max(1, (100 * row.events) / peak) + '%' : 0 }}
              />
            </div>
          ))}
        </div>
        <div className="section-title text-sm">
          <b>Delivery success rate</b>
          <span className="muted text-xs">0 – 100%</span>
        </div>
        <div className="report-plot">
          {days.map((row, i) => (
            <div key={row.day} data-selected={i === selected}>
              {row.successRate !== null && (
                <>
                  <span style={{ height: row.successRate + '%', background: 'var(--good)' }} />
                  <span style={{ height: 100 - row.successRate + '%', background: 'var(--bad)' }} />
                </>
              )}
            </div>
          ))}
        </div>
        <div className="section-title muted text-xs">
          <time>{filters.from}</time>
          {filters.from !== filters.to && <time>{filters.to}</time>}
        </div>
      </div>
      <p className="text-sm mt-4 tabular-nums">{summary}</p>
      <p className="text-xs muted mt-2">
        Select a day or use the arrow keys. <span style={{ color: 'var(--good)' }}>Success</span>{' '}
        and <span style={{ color: 'var(--bad)' }}>failure</span> use completion dates. Gaps indicate
        no completed deliveries.
      </p>
    </section>
  );
}
