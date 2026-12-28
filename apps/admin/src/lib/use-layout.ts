import { useSyncExternalStore } from "react";

/** How someone left the columns of a table. It stays in their browser. */
export interface Layout {
  order: string[];
  /** Only the columns that were shown or hidden by hand. */
  visible: Record<string, boolean>;
  /** In pixels. Empty, the columns share the width there is. */
  sizes: Record<string, number>;
}

const PLAIN: Layout = { order: [], visible: {}, sizes: {} };
const known = new Map<string, Layout>();
const listeners = new Set<() => void>();
const key = (table: string) => `tower:columns:${table}`;

function read(table: string): Layout {
  const held = known.get(table);
  if (held) return held;
  let layout = PLAIN;
  try {
    const { order, visible, sizes } = JSON.parse(
      localStorage.getItem(key(table)) ?? "{}",
    ) as Partial<Layout>;
    layout = {
      order: Array.isArray(order) ? order : [],
      visible: { ...visible },
      sizes: { ...sizes },
    };
  } catch {
    // Not ours, or the browser keeps nothing: the table as it comes.
  }
  known.set(table, layout);
  return layout;
}

function write(table: string, change: (layout: Layout) => Layout) {
  const layout = change(read(table));
  known.set(table, layout);
  try {
    localStorage.setItem(key(table), JSON.stringify(layout));
  } catch {
    // It lasts as long as the page.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLayout(table: string) {
  const layout = useSyncExternalStore(
    subscribe,
    () => read(table),
    () => PLAIN,
  );
  return {
    layout,
    change: (change: (layout: Layout) => Layout) => write(table, change),
    reset: () => write(table, () => PLAIN),
  };
}
