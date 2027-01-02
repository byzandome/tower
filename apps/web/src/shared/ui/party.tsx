"use client";

import { useState } from "react";
import styles from "./ui.module.css";

/** Who takes the other side: someone new, invited by email, or an account that exists. */
export function Party(props: {
  title: string;
  /** The names of the fields: an object with name and email, or the id of an account. */
  person: string;
  account: string;
  accounts: { id: string; name: string }[];
  labels: Record<"new" | "explain" | "existing" | "account" | "name" | "email", string>;
}) {
  const { labels, accounts } = props;
  const [existing, setExisting] = useState(false);
  return (
    <fieldset className={`${styles.form} ${styles.party}`}>
      <legend>{props.title}</legend>
      {accounts.length > 0 && (
        <div className={styles.choice}>
          {[false, true].map((value) => (
            <label key={String(value)}>
              <input
                type="radio"
                name="_party"
                checked={existing === value}
                onChange={() => setExisting(value)}
              />
              {value ? labels.existing : labels.new}
            </label>
          ))}
        </div>
      )}
      {existing ? (
        <div className={styles.fields}>
          <label className={styles.field}>
            {labels.account}
            <select name={props.account} required>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <>
          <div className={styles.fields}>
            <label className={styles.field}>
              {labels.name}
              <input name={`${props.person}.name`} required maxLength={60} autoComplete="off" />
            </label>
            <label className={styles.field}>
              {labels.email}
              <input name={`${props.person}.email`} type="email" required autoComplete="off" />
            </label>
          </div>
          <p className={styles.soft}>{labels.explain}</p>
        </>
      )}
    </fieldset>
  );
}
