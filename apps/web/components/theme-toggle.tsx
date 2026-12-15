'use client';
import { Icon } from './identity';
export function ThemeToggle() {
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label="Switch light or dark theme"
      title="Switch light or dark theme"
      onClick={() => {
        const root = document.documentElement;
        const next = root.dataset.theme === 'light' ? 'dark' : 'light';
        root.dataset.theme = next;
        try {
          localStorage.setItem('relay-theme', next);
        } catch {
          /* Storage may be disabled. */
        }
      }}
    >
      <Icon name="sun" />
      <Icon name="moon" />
    </button>
  );
}
