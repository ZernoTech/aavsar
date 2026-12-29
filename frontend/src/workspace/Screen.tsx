import { lazy, Suspense, type ComponentType, type ReactNode } from "react";

// Load only the code for the selected screen. A failed import stays cached by
// React.lazy, so recovery explicitly reloads the entry page and its asset URLs.
export function lazyScreen<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  return lazy(async () => {
    try {
      return { default: await load() };
    } catch {
      return { default: Unavailable };
    }
  });
}

function Unavailable() {
  return (
    <section className="card single" role="alert">
      <h2>Could not load this screen</h2>
      <p>Check your connection, then reload Aavsar to get the latest version.</p>
      <button className="primary" onClick={() => window.location.reload()}>
        Reload Aavsar
      </button>
    </section>
  );
}

export function Screen({ children }: { children: ReactNode }) {
  return <Suspense fallback={<p role="status">Loading screen…</p>}>{children}</Suspense>;
}
