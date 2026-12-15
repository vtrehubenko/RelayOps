import Link from 'next/link';

const paths = {
  chart: 'M3 3v18h18M8 16v-5m5 5V5m5 11V8',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  route: 'M5 8a3 3 0 1 1 .01 0M19 22a3 3 0 1 1 .01 0M8 5h9a3.5 3.5 0 0 1 0 7H7a3.5 3.5 0 0 0 0 7h9',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  send: 'M21 3 3 10l8 3 3 8zM11 13 21 3',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  retry: 'M4 11a8 8 0 1 1 2 7M4 5v6h6',
  alert: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 7v6m0 4h.01',
  check: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M8 12l3 3 5-6',
  layers: 'M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5',
  settings:
    'M3 6h4m4 0h10M3 12h11m4 0h3M3 18h6m4 0h8M11 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M18 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M13 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  moon: 'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z',
  inbox: 'M3 12l3-8h12l3 8v7H3zM3 12h5l2 3h4l2-3h5',
  code: 'M7 6l-6 6 6 6M17 6l6 6-6 6M14 4l-4 16',
  menu: 'M3 6h18M3 12h18M3 18h18',
};
export type IconName = keyof typeof paths;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Mark() {
  return (
    <svg viewBox="0 0 36 32" width="36" height="32" fill="currentColor" aria-hidden="true">
      <path d="M1 3h10l10 13-10 13H1l10-13zM16 3h10l10 13-10 13H16l10-13z" />
    </svg>
  );
}
export function Brand({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="brand">
      <Mark />
      RelayOps
    </Link>
  );
}
