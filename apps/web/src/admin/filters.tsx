"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useTransition } from "react";
import styles from "./admin.module.css";
import { type Query, withQuery } from "./query.ts";

/** Filters that apply as they change. They live in the address, so a view can be kept or shared. */
export function Filters(props: {
  path: string;
  /** What to keep as it is, such as the order. A new filter goes back to the first page. */
  keep: Query;
  /** The filters in the address now. */
  values: Query;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const { values } = props;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Clearing the filters or going back changes the address, and the fields follow it. Not while
  // something chosen has yet to reach the address, nor to take away the space of a second word.
  useEffect(() => {
    if (timer.current !== undefined) return;
    for (const field of form.current?.elements ?? [])
      if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) {
        const value = values[field.name] ?? "";
        if (field.value.trim() !== value) field.value = value;
      }
  }, [values]);

  function apply(form: HTMLFormElement) {
    clearTimeout(timer.current);
    timer.current = undefined;
    const chosen: Query = {};
    for (const [name, value] of new FormData(form))
      if (typeof value === "string" && value.trim()) chosen[name] = value.trim();
    startTransition(() =>
      router.replace(withQuery(props.path, props.keep, chosen), { scroll: false }),
    );
  }

  return (
    <form
      ref={form}
      role="search"
      className={styles.filters}
      aria-busy={pending}
      onSubmit={(event) => {
        event.preventDefault();
        apply(event.currentTarget);
      }}
      onChange={(event) => {
        const form = event.currentTarget;
        const typing = (event.target as Element).matches('input[type="search"]');
        clearTimeout(timer.current);
        timer.current = setTimeout(() => apply(form), typing ? 350 : 0);
      }}
    >
      {props.children}
    </form>
  );
}
