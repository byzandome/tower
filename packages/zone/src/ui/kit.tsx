import type { InputHTMLAttributes, ReactNode } from "react";
import type { MessageKey, translator } from "../translate.ts";
import type { FormMessages } from "./api-form.tsx";
import styles from "./ui.module.css";

export type T = ReturnType<typeof translator>;

export const formMessages = (
  t: T,
  conflict: MessageKey = "form.conflict",
  done: MessageKey = "common.saved",
): FormMessages => ({
  done: t(done),
  invalid: t("form.invalid"),
  conflict: t(conflict),
  forbidden: t("form.forbidden"),
  expired: t("session.expired"),
  unavailable: t("session.unavailable"),
});

export function Field({
  label,
  hint,
  as,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  /** What the text means to the API: euros go as cents, and kWh or m³ as Wh or litres. */
  as?: "euros" | "thousandths" | "number";
}) {
  return (
    <label className={styles.field}>
      {label}
      <input data-as={as} {...input} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Select(props: {
  label: string;
  hint?: string;
  name: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
}) {
  return (
    <label className={styles.field}>
      {props.label}
      <select name={props.name} defaultValue={props.defaultValue}>
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {props.hint && <small>{props.hint}</small>}
    </label>
  );
}

export function Disclosure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className={styles.disclosure}>
      <summary>{label}</summary>
      {children}
    </details>
  );
}

export function Facts({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <dl className={styles.facts}>
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Header(props: {
  t: T;
  home: string;
  /** The other zone, when there is something there for this person. */
  other?: { href: string; label: string };
}) {
  return (
    <header className={`${styles.header} glass`}>
      <a className={styles.mark} href={props.home}>
        Tower
      </a>
      {/* Another zone: a plain link, because `Link` cannot cross (ADR 0020). */}
      {props.other && (
        <a className={styles.quiet} href={props.other.href}>
          {props.other.label}
        </a>
      )}
      <a className={styles.quiet} href="/account">
        {props.t("nav.account")}
      </a>
      <form method="post" action="/auth/logout">
        <button className={styles.quiet}>{props.t("session.sign_out")}</button>
      </form>
    </header>
  );
}
