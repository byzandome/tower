"use client";

import type { T } from "@tower/zone/ui";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./admin.module.css";

export interface Edit {
  type: "text" | "date" | "euros";
  /** The property of the row, which is also what the API calls it. */
  field: string;
  required?: boolean;
  maxLength?: number;
}

type Value = string | number | null;

/** A cell that becomes a field. Enter or leaving it saves, and Escape leaves it as it was. */
export function EditCell(props: {
  t: T;
  label: string;
  edit: Edit;
  value: Value;
  /** Tells whether it was saved. */
  save: (value: Value) => Promise<boolean>;
  children: ReactNode;
}) {
  const { t, label, edit, value } = props;
  const euros = edit.type === "euros";
  const before = value === null ? "" : euros ? (Number(value) / 100).toFixed(2) : String(value);
  const [state, setState] = useState<"still" | "editing" | "saving">("still");
  const button = useRef<HTMLButtonElement>(null);
  /** The keyboard goes back to where it was; the mouse is already somewhere else. */
  const comeBack = useRef(false);
  useEffect(() => {
    if (state === "editing" || !comeBack.current) return;
    comeBack.current = false;
    button.current?.focus();
  }, [state]);

  async function commit(input: HTMLInputElement) {
    const text = input.value.trim();
    // A half-typed date reads as empty, so what the browser says of it goes first.
    if (!input.checkValidity()) {
      if (comeBack.current) {
        comeBack.current = false;
        input.reportValidity();
      } else setState("still");
      return;
    }
    if (text === before) {
      setState("still");
      return;
    }
    setState("saving");
    await props.save(text === "" ? null : euros ? Math.round(Number(text) * 100) : text);
    setState("still");
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    // Escape would also close what is open beside the table.
    event.preventDefault();
    comeBack.current = true;
    if (event.key === "Enter") void commit(event.currentTarget);
    else setState("still");
  }

  if (state === "editing")
    return (
      <input
        className={styles.editing}
        aria-label={label}
        // It appears because someone asked for it.
        autoFocus
        type={euros ? "number" : edit.type}
        {...(euros && { min: "0.01", step: "0.01", inputMode: "decimal" as const })}
        required={edit.required}
        maxLength={edit.maxLength}
        defaultValue={before}
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          if (!comeBack.current) void commit(event.currentTarget);
        }}
      />
    );
  return (
    <button
      ref={button}
      type="button"
      className={styles.edit}
      aria-label={[t("table.edit", { column: label }), before].filter(Boolean).join(": ")}
      aria-busy={state === "saving"}
      onClick={() => state === "still" && setState("editing")}
    >
      {props.children || <span className={styles.missing}>{t("table.edit.empty")}</span>}
    </button>
  );
}
