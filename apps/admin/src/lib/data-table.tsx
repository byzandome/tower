"use client";

import {
  columnOrderingFeature,
  columnResizingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  functionalUpdate,
  type RowSelectionState,
  rowSelectionFeature,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { T } from "@tower/zone/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import styles from "./admin.module.css";
import { ColumnsMenu } from "./columns-menu.tsx";
import { type Edit, EditCell } from "./edit-cell.tsx";
import { type Query, withQuery } from "./query.ts";
import type { Found } from "./table.tsx";
import { useLayout } from "./use-layout.ts";
import { MOST, useRows } from "./use-rows.ts";

export interface Column<Row> {
  id: string;
  label: string;
  /** Pixels, before anyone changes them. */
  size: number;
  /** Not seen until someone asks for it. */
  hidden?: boolean;
  /** How the API calls it to sort by it. */
  sort?: string;
  /** Numbers and amounts go to the right, to be compared. */
  numeric?: boolean;
  cell: (row: Row) => ReactNode;
  /** For whoever may change it. */
  edit?: Edit & { field: keyof Row };
}

/** What every table gets from its page. */
export interface TableProps<Row> {
  /** The address of the page, where the filters, the order and what is open are. */
  path: string;
  query: Query;
  /** Where in the API the rest of the rows come from. */
  source?: string;
  found: Found<Row>;
  filtered: boolean;
  /** How many were found and what they add up to. */
  summary: ReactNode;
}

const SELECT = "select";
const ROW_HEIGHT = 40;
const MIN_WIDTH = 64;
const STEP = 16;

// PostgreSQL filters and sorts, so TanStack has only what happens in the browser.
const features = tableFeatures({
  columnOrderingFeature,
  columnResizingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  rowSelectionFeature,
});

/**
 * A table whose filters and order are in the address, and that brings its rows as they are needed.
 * The first column opens the row; the others can be hidden, moved and resized.
 */
export function DataTable<Row extends { id: string }>(
  props: TableProps<Row> & {
    t: T;
    /** What its columns are remembered as. */
    name: string;
    caption: string;
    defaultSort: string;
    /** The same ones in every render. */
    columns: Column<Row>[];
    /** What a row opens beside the table… */
    open?: (row: Row) => string;
    /** …or the page it goes to. */
    rowHref?: (row: Row) => string;
    /** How a row is called, for whoever cannot see it. */
    rowName: (row: Row) => string;
    /** What can be done with several rows. With it, they can be selected. */
    bulk?: (ids: string[], done: () => void) => ReactNode;
    /** Saves a cell and gives what went wrong, if anything. */
    save?: (id: string, changes: Partial<Row>) => Promise<string | undefined>;
  },
) {
  const { t, path, query, source, found, columns, bulk } = props;
  const router = useRouter();
  const { rows: data, hasMore, state, load, applied } = useRows(source, found);
  const [error, setError] = useState<string>();
  const scroller = useRef<HTMLDivElement>(null);

  // ---- Columns ------------------------------------------------------------------------------

  const { layout, change, reset } = useLayout(props.name);
  const byId = useMemo(() => new Map(columns.map((column) => [column.id, column])), [columns]);
  const [first, ...others] = columns.map(({ id }) => id);
  // A column the visitor never placed, such as a new one, goes after the others.
  const order = [
    ...layout.order.filter((id) => others.includes(id)),
    ...others.filter((id) => !layout.order.includes(id)),
  ];
  const seen = (id: string) => layout.visible[id] ?? !byId.get(id)?.hidden;
  const resized = Object.keys(layout.sizes).length > 0;
  const definitions = useMemo(
    () => [
      ...(bulk ? [{ id: SELECT, size: 44, minSize: 44, enableResizing: false }] : []),
      ...columns.map(({ id, size }) => ({ id, size, minSize: MIN_WIDTH })),
    ],
    // Only whether there is one.
    [columns, Boolean(bulk)],
  );

  // ---- Selection ----------------------------------------------------------------------------

  const [chosen, setChosen] = useState<{ source?: string; ids: RowSelectionState }>({ ids: {} });
  // With other filters, nobody should act on rows that are no longer seen.
  const rowSelection = chosen.source === source ? chosen.ids : {};
  const choose = (ids: RowSelectionState) => setChosen({ source, ids });

  const table = useTable({
    features,
    columns: definitions,
    data,
    getRowId: (row) => row.id,
    enableRowSelection: Boolean(bulk),
    columnResizeMode: "onChange",
    state: {
      columnOrder: [SELECT, first!, ...order],
      columnVisibility: Object.fromEntries(others.map((id) => [id, seen(id)])),
      columnSizing: layout.sizes,
      rowSelection,
    },
    onColumnSizingChange: (updater) =>
      change((now) => ({ ...now, sizes: functionalUpdate(updater, now.sizes) })),
    onRowSelectionChange: (updater) => choose(functionalUpdate(updater, rowSelection)),
  });
  const headers = table.getHeaderGroups()[0]?.headers ?? [];
  const rows = table.getRowModel().rows;
  const selected = data.filter(({ id }) => rowSelection[id]).map(({ id }) => id);
  const all = selected.length > 0 && selected.length === data.length;

  /** The columns share the width until one is changed; from there each keeps the one it had. */
  function fixSizes() {
    if (resized) return;
    const cells = scroller.current?.querySelectorAll<HTMLElement>("th[data-column]") ?? [];
    const sizes = Object.fromEntries(
      [...cells].map((cell) => [cell.dataset.column!, Math.round(cell.offsetWidth)]),
    );
    flushSync(() => change((now) => ({ ...now, sizes })));
  }

  // ---- Scrolling ----------------------------------------------------------------------------

  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (index) => rows[index]!.id,
    overscan: 12,
    // What the server draws, which has no window to measure.
    initialRect: { width: 1000, height: 1000 },
  });
  const drawn = virtual.getVirtualItems();
  const above = drawn[0]?.start ?? 0;
  const below = virtual.getTotalSize() - (drawn.at(-1)?.end ?? 0);

  const nearEnd = (drawn.at(-1)?.index ?? 0) >= rows.length - 20;
  useEffect(() => {
    if (nearEnd && hasMore && state === "ready") void load();
  });

  const shown = useRef(source);
  useEffect(() => {
    if (shown.current === source) return;
    shown.current = source;
    scroller.current?.scrollTo({ top: 0 });
  }, [source]);

  // ---- Changing a cell ----------------------------------------------------------------------

  async function save(id: string, changes: Partial<Row>) {
    const problem = await props.save!(id, changes);
    setError(problem);
    if (problem) return false;
    applied(id, changes);
    router.refresh();
    return true;
  }

  const sort = query.sort ?? props.defaultSort;
  return (
    <>
      <div className={styles.toolbar}>
        {bulk && selected.length > 0 ? (
          <div className={styles.bulk}>
            <strong role="status">
              {selected.length === 1
                ? t("table.selected.one")
                : t("table.selected", { count: String(selected.length) })}
            </strong>
            {all && hasMore && found.total <= MOST && (
              <button
                type="button"
                disabled={state === "loading"}
                onClick={async () => {
                  const rest = await load(MOST);
                  if (rest)
                    choose(Object.fromEntries([...data, ...rest].map(({ id }) => [id, true])));
                }}
              >
                {t("table.select.found", { count: String(found.total) })}
              </button>
            )}
            {bulk(selected, () => choose({}))}
            <button type="button" onClick={() => choose({})}>
              {t("table.select.clear")}
            </button>
          </div>
        ) : (
          props.summary
        )}
        {found.total > 0 && (
          <ColumnsMenu
            t={t}
            columns={order.map((id) => ({ id, label: byId.get(id)!.label, visible: seen(id) }))}
            show={(id, visible) =>
              change((now) => ({ ...now, visible: { ...now.visible, [id]: visible } }))
            }
            move={(id, by) => {
              const at = order.indexOf(id);
              const next = order.toSpliced(at, 1).toSpliced(at + by, 0, id);
              change((now) => ({ ...now, order: next }));
            }}
            reset={
              resized || layout.order.length > 0 || Object.keys(layout.visible).length > 0
                ? reset
                : undefined
            }
          />
        )}
      </div>
      {error && (
        <p role="alert" className={styles.problem}>
          {error}
        </p>
      )}
      {found.total === 0 ? (
        <p className={styles.none}>{t(props.filtered ? "table.none" : "table.empty")}</p>
      ) : (
        <div ref={scroller} className={styles.scroll}>
          <table
            className={styles.table}
            aria-rowcount={found.total + 1}
            style={resized ? { width: table.getTotalSize() } : { minWidth: table.getTotalSize() }}
          >
            <caption>{props.caption}</caption>
            <colgroup>
              {headers.map(({ column }) => (
                <col key={column.id} style={{ width: column.getSize() }} />
              ))}
            </colgroup>
            <thead>
              <tr aria-rowindex={1}>
                {headers.map((header) => {
                  const column = byId.get(header.column.id);
                  if (!column)
                    return (
                      <th key={header.id} scope="col" className={styles.pick}>
                        <label>
                          <input
                            type="checkbox"
                            aria-label={t("table.select.all")}
                            checked={all}
                            ref={(box) => {
                              if (box) box.indeterminate = selected.length > 0 && !all;
                            }}
                            onChange={table.getToggleAllRowsSelectedHandler()}
                          />
                        </label>
                      </th>
                    );
                  const up = sort === column.sort;
                  const down = sort === `-${column.sort}`;
                  const width = header.column.getSize();
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      data-column={column.id}
                      className={column.numeric ? styles.numeric : undefined}
                      aria-sort={
                        column.sort && (up || down) ? (up ? "ascending" : "descending") : undefined
                      }
                    >
                      {column.sort ? (
                        <Link
                          scroll={false}
                          href={withQuery(path, query, {
                            sort: up ? `-${column.sort}` : column.sort,
                          })}
                        >
                          {column.label}
                        </Link>
                      ) : (
                        column.label
                      )}
                      <span
                        role="separator"
                        tabIndex={0}
                        aria-orientation="vertical"
                        aria-label={t("table.column.width", { column: column.label })}
                        aria-valuenow={Math.round(width)}
                        aria-valuemin={MIN_WIDTH}
                        className={styles.grip}
                        data-moving={header.column.getIsResizing() || undefined}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          fixSizes();
                          header.getResizeHandler()(event);
                        }}
                        onTouchStart={(event) => {
                          fixSizes();
                          header.getResizeHandler()(event);
                        }}
                        onKeyDown={(event) => {
                          const by = { ArrowLeft: -STEP, ArrowRight: STEP }[event.key];
                          if (!by) return;
                          event.preventDefault();
                          fixSizes();
                          change((now) => ({
                            ...now,
                            sizes: {
                              ...now.sizes,
                              [column.id]: Math.max(
                                MIN_WIDTH,
                                (now.sizes[column.id] ?? column.size) + by,
                              ),
                            },
                          }));
                        }}
                      />
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {above > 0 && (
                <tr aria-hidden="true" className={styles.gap}>
                  <td colSpan={headers.length} style={{ height: above }} />
                </tr>
              )}
              {drawn.map(({ index }) => {
                const row = rows[index]!;
                const item = row.original;
                const open = props.open?.(item);
                return (
                  <tr
                    key={row.id}
                    ref={virtual.measureElement}
                    data-index={index}
                    aria-rowindex={index + 2}
                    aria-selected={bulk ? row.getIsSelected() : undefined}
                    data-open={(open && query.open === open) || undefined}
                  >
                    {headers.map(({ column: { id } }) => {
                      const column = byId.get(id);
                      if (!column)
                        return (
                          <td key={id} className={styles.pick}>
                            <label>
                              <input
                                type="checkbox"
                                aria-label={t("table.select.row", { name: props.rowName(item) })}
                                checked={row.getIsSelected()}
                                onChange={row.getToggleSelectedHandler()}
                              />
                            </label>
                          </td>
                        );
                      const { edit } = column;
                      return (
                        <td key={id} className={column.numeric ? styles.numeric : undefined}>
                          {id === first ? (
                            <Link
                              className={styles.rowLink}
                              scroll={Boolean(props.rowHref)}
                              // One request per row in sight would be too many.
                              prefetch={false}
                              href={
                                props.rowHref?.(item) ??
                                withQuery(path, query, { open, place: undefined, year: undefined })
                              }
                            >
                              {column.cell(item)}
                            </Link>
                          ) : edit && props.save ? (
                            <EditCell
                              t={t}
                              label={column.label}
                              edit={edit}
                              value={item[edit.field] as string | number | null}
                              save={(value) =>
                                save(row.id, { [edit.field]: value } as Partial<Row>)
                              }
                            >
                              {column.cell(item)}
                            </EditCell>
                          ) : (
                            column.cell(item)
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {below > 0 && (
                <tr aria-hidden="true" className={styles.gap}>
                  <td colSpan={headers.length} style={{ height: below }} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {state === "loading" && (
        <p role="status" className={styles.more}>
          {t("table.loading")}
        </p>
      )}
      {state === "failed" && (
        <p role="alert" className={styles.more}>
          {t("table.load_failed")}{" "}
          <button type="button" onClick={() => void load()}>
            {t("common.error.retry")}
          </button>
        </p>
      )}
    </>
  );
}
