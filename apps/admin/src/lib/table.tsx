import type { T } from "@tower/zone/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./admin.module.css";

/** What the API gives of a table: some rows, and how many there are. */
export interface Found<Row> {
  rows: Row[];
  total: number;
}

/** A small window with its word: the colour never says it alone. */
export function State({
  light,
  children,
}: {
  light: "lit" | "dark" | "shut";
  children: ReactNode;
}) {
  return (
    <span className={styles.state}>
      <span aria-hidden="true" className={`${styles.pane} ${styles[light]}`} />
      {children}
    </span>
  );
}

export function PageHead(props: { title: string; children?: ReactNode }) {
  return (
    <div className={styles.head}>
      <h1>{props.title}</h1>
      {props.children && <div className={styles.tools}>{props.children}</div>}
    </div>
  );
}

/** How many were found and what they add up to, with a way back to all of them. */
export function Results(props: { t: T; total: number; facts?: string[]; clear?: string }) {
  const { t, total } = props;
  return (
    <p className={styles.results}>
      <strong>
        {total === 1 ? t("table.count.one") : t("table.count", { count: String(total) })}
      </strong>
      {props.facts?.map((fact) => (
        <span key={fact}>{fact}</span>
      ))}
      {props.clear && (
        <Link href={props.clear} scroll={false}>
          {t("table.clear")}
        </Link>
      )}
    </p>
  );
}

export const kindOptions = <Kind extends string>(
  kinds: readonly Kind[],
  label: (kind: Kind) => string,
) => kinds.map((value) => ({ value, label: label(value) }));

/** An account that Tower named after the Unit it leases, without repeating what the row says. */
export const accountName = (name: string | null, building: string, unit: string | null) =>
  name?.replace(` (${building}, ${unit})`, "");
