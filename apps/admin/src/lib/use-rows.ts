import { signInAgain } from "@tower/zone/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Found } from "./table.tsx";

/** How many rows each scroll to the end brings, and the most the API gives at once. */
const STRETCH = 100;
export const MOST = 1000;

interface More<Row> {
  source?: string;
  rows: Row[];
  state: "ready" | "loading" | "failed" | "end";
}

async function fetchRows<Row>(source: string, offset: number, limit: number) {
  const join = source.includes("?") ? "&" : "?";
  const response = await fetch(`/api${source}${join}offset=${offset}&limit=${limit}`);
  if (response.status === 401) signInAgain();
  if (!response.ok) throw new Error(`The API answered ${response.status}`);
  return ((await response.json()) as Found<Row>).rows;
}

/**
 * The rows of a table: the first ones come with the page, and the rest from `source`, the address
 * in the API with its filters and order, as the visitor scrolls.
 */
export function useRows<Row extends { id: string }>(source: string | undefined, found: Found<Row>) {
  const [kept, setMore] = useState<More<Row>>({ rows: [], state: "ready" });
  // What was brought for other filters is of no use here.
  const more: More<Row> = useMemo(
    () => (kept.source === source ? kept : { source, rows: [], state: "ready" }),
    [kept, source],
  );
  /** What was just saved in a cell, until the rows come again. */
  const [edits, setEdits] = useState<Record<string, Partial<Row>>>({});

  const rows = useMemo(() => {
    // A row may come twice if others were added or removed between two stretches.
    const byId = new Map<string, Row>();
    for (const row of [...found.rows, ...more.rows])
      if (!byId.has(row.id)) byId.set(row.id, { ...row, ...edits[row.id] });
    return [...byId.values()];
  }, [found, more, edits]);

  const held = found.rows.length + more.rows.length;
  const hasMore = source !== undefined && more.state !== "end" && held < found.total;

  /** Brings the next rows. Gives nothing when they do not come. */
  async function load(limit = STRETCH) {
    if (!source || more.state === "loading") return undefined;
    setMore({ ...more, state: "loading" });
    const next = await fetchRows<Row>(source, held, limit).catch(() => undefined);
    setMore((now) =>
      now.source !== source
        ? now
        : next
          ? { source, rows: [...now.rows, ...next], state: next.length > 0 ? "ready" : "end" }
          : { ...now, state: "failed" },
    );
    return next;
  }

  // The page came again, after a change or on opening a row, so the rest may be old too.
  const seen = useRef(found);
  const count = more.rows.length;
  useEffect(() => {
    if (seen.current === found) return;
    seen.current = found;
    let current = true;
    const stretches = source
      ? Array.from({ length: Math.ceil(count / MOST) }, (_, i) =>
          fetchRows<Row>(source, found.rows.length + i * MOST, Math.min(MOST, count - i * MOST)),
        )
      : [];
    void Promise.all(stretches)
      .then((fresh) => {
        if (!current) return;
        if (fresh.length > 0)
          setMore((now) =>
            now.source === source
              ? { ...now, rows: fresh.flat(), state: now.state === "loading" ? "loading" : "ready" }
              : now,
          );
        setEdits({});
      })
      // What is there stays, a little older.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [found, source, count]);

  return {
    rows,
    hasMore,
    state: more.state,
    load,
    applied: (id: string, changes: Partial<Row>) =>
      setEdits((now) => ({ ...now, [id]: { ...now[id], ...changes } })),
  };
}
