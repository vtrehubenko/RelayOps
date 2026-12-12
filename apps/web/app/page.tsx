import { ConnectionStatus } from '../components/connection-status';
import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-20">
      <p className="mb-8 text-sm font-semibold tracking-widest text-emerald-300">RELAYOPS</p>
      <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
        Reliable webhooks.
        <br />
        <span className="text-slate-400">Complete visibility.</span>
      </h1>
      <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-400">
        The foundation for webhook delivery, real-time monitoring, and debugging. Built for
        developers.
      </p>
      <div className="mt-8 flex gap-3">
        <Link className="button primary" href="/register">
          Create your workspace ↗
        </Link>
        <Link className="button secondary" href="/login">
          Sign in
        </Link>
      </div>
      <ConnectionStatus />
      <p className="mt-6 text-xs text-slate-500">
        Foundation preview · Delivery and monitoring features are not yet available.
      </p>
    </main>
  );
}
