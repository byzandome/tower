"use client";

import { type Expense, formatDay, formatEuros, type T } from "@tower/zone/ui";
import { type Locale, translator } from "@tower/zone/translate";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import styles from "./admin.module.css";
import { type Column, DataTable, type TableProps } from "./data-table.tsx";
import { send } from "./send.ts";
import { accountName } from "./table.tsx";

export interface ExpenseRow {
  id: string;
  kind: Expense["kind"];
  issuedOn: string;
  paidOn: string | null;
  amountCents: number;
  supplier: string | null;
  invoiceNumber: string | null;
  building: string;
  unit: string | null;
  lessee: string | null;
  hasDocument: boolean;
}

export function ExpensesTable(
  props: TableProps<ExpenseRow> & { locale: Locale; organizationId: string; canManage: boolean },
) {
  const { locale, organizationId, canManage, ...rest } = props;
  const t = useMemo(() => translator(locale), [locale]);
  const columns = useMemo<Column<ExpenseRow>[]>(
    () => [
      {
        id: "kind",
        label: t("expense.kind"),
        size: 110,
        sort: "kind",
        cell: (row) => t(`expense.kind.${row.kind}`),
      },
      {
        id: "issuedOn",
        label: t("expense.issued_on"),
        size: 165,
        sort: "issuedOn",
        cell: (row) => formatDay(locale, row.issuedOn),
        edit: { type: "date", field: "issuedOn", required: true },
      },
      {
        id: "amount",
        label: t("expense.amount"),
        size: 125,
        sort: "amount",
        numeric: true,
        cell: (row) => formatEuros(locale, row.amountCents),
        edit: { type: "euros", field: "amountCents", required: true },
      },
      {
        id: "payment",
        label: t("expense.paid_on"),
        size: 130,
        cell: (row) =>
          row.paidOn ? (
            formatDay(locale, row.paidOn)
          ) : (
            <strong className={styles.due}>{t("expense.pending")}</strong>
          ),
        edit: { type: "date", field: "paidOn" },
      },
      {
        id: "building",
        label: t("table.building"),
        size: 130,
        sort: "building",
        cell: (row) => row.building,
      },
      {
        id: "unit",
        label: t("units.unit"),
        size: 125,
        cell: (row) => row.unit ?? t("expense.whole_building"),
      },
      {
        id: "supplier",
        label: t("expense.supplier"),
        size: 145,
        sort: "supplier",
        cell: (row) => row.supplier,
        edit: { type: "text", field: "supplier", maxLength: 120 },
      },
      {
        id: "borneBy",
        label: t("expense.borne_by"),
        size: 125,
        cell: (row) =>
          accountName(row.lessee, row.building, row.unit) ?? t("expense.borne_by.owner"),
      },
      {
        id: "invoiceNumber",
        label: t("expense.invoice_number"),
        size: 160,
        hidden: true,
        cell: (row) => row.invoiceNumber,
        edit: { type: "text", field: "invoiceNumber", maxLength: 60 },
      },
      {
        id: "document",
        label: t("expense.document"),
        size: 90,
        hidden: true,
        cell: (row) => row.hasDocument && t("expense.document.yes"),
      },
    ],
    [t, locale],
  );
  const path = `/organizations/${organizationId}/expenses`;
  return (
    <DataTable
      {...rest}
      t={t}
      name="expenses"
      caption={t("expenses.title")}
      defaultSort="-issuedOn"
      columns={columns}
      open={(row) => row.id}
      rowName={(row) =>
        [
          t(`expense.kind.${row.kind}`),
          formatEuros(locale, row.amountCents),
          formatDay(locale, row.issuedOn),
        ].join(", ")
      }
      {...(canManage && {
        bulk: (ids: string[], done: () => void) => <Bulk t={t} path={path} ids={ids} done={done} />,
        save: (id: string, changes: Partial<ExpenseRow>) =>
          send(t, "PATCH", path, { expenseIds: [id], changes }),
      })}
    />
  );
}

/** What can be done with several Expenses at once: all of them change, or none does. */
function Bulk(props: { t: T; path: string; ids: string[]; done: () => void }) {
  const { t, path, ids } = props;
  const router = useRouter();
  const paidOn = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string>();

  async function act(method: "PATCH" | "POST", to: string, body: object) {
    setSending(true);
    const problem = await send(t, method, to, { expenseIds: ids, ...body });
    setSending(false);
    setError(problem);
    setSure(false);
    if (problem) return;
    props.done();
    router.refresh();
  }

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void act("PATCH", path, { changes: { paidOn: paidOn.current!.value } });
        }}
      >
        <input
          ref={paidOn}
          type="date"
          required
          aria-label={t("expense.paid_on")}
          // Today, where the visitor is.
          defaultValue={new Date().toLocaleDateString("sv")}
        />
        <button disabled={sending}>{t("expense.bulk.pay")}</button>
      </form>
      <button
        type="button"
        disabled={sending}
        onClick={() => void act("PATCH", path, { changes: { paidOn: null } })}
      >
        {t("expense.bulk.unpay")}
      </button>
      <button
        type="button"
        disabled={sending}
        data-danger={sure || undefined}
        // Asking for more rows takes the certainty away.
        key={ids.length}
        onBlur={() => setSure(false)}
        onClick={() => (sure ? void act("POST", `${path}/deletions`, {}) : setSure(true))}
      >
        {sure
          ? t("expense.bulk.delete.submit", { count: String(ids.length) })
          : t("expense.bulk.delete")}
      </button>
      {error && (
        <p role="alert" className={styles.problem}>
          {error}
        </p>
      )}
    </>
  );
}
