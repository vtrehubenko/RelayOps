import Link from 'next/link';
import { Brand, Icon } from '../components/identity';
import { ThemeToggle } from '../components/theme-toggle';
import { RelayMap } from '../components/relay-map';
import { ConnectionStatus } from '../components/connection-status';

const steps = [
  [
    'inbox',
    'Receive events',
    'Give each integration a stable webhook URL. Verify signatures and keep the original request body.',
  ],
  [
    'route',
    'Route deliveries',
    'Forward each event to active HTTPS destinations. Temporary failures retry automatically.',
  ],
  [
    'retry',
    'Inspect & replay',
    'Trace every attempt, review response times and replay failed deliveries from one place.',
  ],
] as const;
export default function HomePage() {
  return (
    <main className="landing">
      <header className="site-bar">
        <Brand />
        <nav aria-label="Site">
          <a href="#workflow">How it works</a>
          <a href="#reliability">Reliability</a>
        </nav>
        <div className="flex items-center gap-4">
          <ThemeToggle />
          <Link href="/login">Sign in</Link>
          <Link href="/register" className="button primary hidden sm:inline-flex">
            Get started <Icon name="arrow" size={16} />
          </Link>
        </div>
      </header>
      <section className="hero">
        <div>
          <span className="signal-label">
            <Icon name="pulse" /> Webhook infrastructure
          </span>
          <h1>
            Reliable webhooks.
            <br />
            <em>Complete visibility.</em>
          </h1>
          <p>
            Receive, route and debug webhooks across your services. See every delivery attempt and
            recover failed events without losing the original payload.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link className="button primary" href="/register">
              Create workspace <Icon name="arrow" />
            </Link>
            <a href="#workflow" className="button secondary">
              How it works
            </a>
          </div>
        </div>
        <RelayMap />
      </section>
      <section className="workflow" id="workflow" aria-label="How it works">
        {steps.map(([icon, title, description], i) => (
          <article key={title}>
            <div className="flex items-center justify-between">
              <Icon name={icon} size={25} />
              <span className="eyebrow">0{i + 1}</span>
            </div>
            <h2>{title}</h2>
            <p>{description}</p>
          </article>
        ))}
      </section>
      <section className="reliability" id="reliability">
        <div>
          <span className="eyebrow">Reliability</span>
          <h2>What happens when delivery fails?</h2>
        </div>
        <div>
          {[
            [
              'When does RelayOps retry?',
              'Timeouts, network errors, HTTP 408, 425, 429 and server errors can trigger retries with increasing delays. Permanent failures stay available for inspection.',
            ],
            [
              'Can a destination receive an event twice?',
              'Yes. After an interrupted request, RelayOps may send the event again. Deduplicate using the stable Idempotency-Key header.',
            ],
            [
              'Who can replay a delivery?',
              'Workspace owners can replay failed deliveries to their original destinations. Members can inspect events and attempts.',
            ],
          ].map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <footer className="site-bar">
        <Brand />
        <ConnectionStatus />
      </footer>
    </main>
  );
}
