"use client";

import type { T } from "@tower/zone/ui";
import { useEffect, useRef } from "react";
import styles from "./admin.module.css";

/** Which columns are seen, and in which order. */
export function ColumnsMenu(props: {
  t: T;
  /** In their order, without the one that opens the row, which is always first. */
  columns: { id: string; label: string; visible: boolean }[];
  show: (id: string, visible: boolean) => void;
  move: (id: string, by: -1 | 1) => void;
  /** Only when there is something to undo. */
  reset?: () => void;
}) {
  const { t, columns } = props;
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node))
        menu.current.open = false;
    };
    addEventListener("pointerdown", onDown);
    return () => removeEventListener("pointerdown", onDown);
  }, []);
  return (
    <details
      ref={menu}
      className={styles.columns}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !menu.current?.open) return;
        event.preventDefault();
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      }}
    >
      <summary>{t("table.columns")}</summary>
      <div className={styles.choices}>
        <ul>
          {columns.map(({ id, label, visible }, i) => (
            <li key={id}>
              <label>
                <input
                  type="checkbox"
                  checked={visible}
                  onChange={(event) => props.show(id, event.target.checked)}
                />
                {label}
              </label>
              <button
                type="button"
                aria-label={t("table.column.earlier", { column: label })}
                aria-disabled={i === 0}
                onClick={() => i > 0 && props.move(id, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={t("table.column.later", { column: label })}
                aria-disabled={i === columns.length - 1}
                onClick={() => i < columns.length - 1 && props.move(id, 1)}
              >
                ↓
              </button>
            </li>
          ))}
        </ul>
        {props.reset && (
          <button type="button" className={styles.reset} onClick={props.reset}>
            {t("table.columns.reset")}
          </button>
        )}
      </div>
    </details>
  );
}
