"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";
import styles from "./admin.module.css";

/** What a row opens, beside its table. Escape or the link closes it. */
export function SidePanel(props: {
  title: string;
  close: { href: string; label: string };
  children: ReactNode;
}) {
  const router = useRouter();
  const panel = useRef<HTMLElement>(null);
  const { href } = props.close;
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) router.push(href, { scroll: false });
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [router, href]);
  return (
    <aside ref={panel} tabIndex={-1} className={styles.panel} aria-label={props.title}>
      <Link className={styles.close} href={href} scroll={false}>
        {props.close.label}
      </Link>
      {props.children}
    </aside>
  );
}
