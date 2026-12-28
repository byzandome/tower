import type { Locale } from "../translate.ts";
import { ApiForm } from "./api-form.tsx";
import { FILE_FIELD, FILE_TYPES } from "./file-field.ts";
import { Disclosure, Facts, Field, formMessages, Select, type T } from "./kit.tsx";
import { formatDay, formatEuros } from "./leasing.tsx";
import styles from "./ui.module.css";

const EXPENSE_KINDS = [
  "community_fee",
  "property_tax",
  "insurance",
  "electricity",
  "water",
  "gas",
  "repair",
  "other",
] as const;

export interface Expense {
  id: string;
  organizationId: string;
  building: { id: string; name: string };
  /** `null` is the whole Building. */
  unit: { id: string; name: string } | null;
  kind: (typeof EXPENSE_KINDS)[number];
  description: string | null;
  amountCents: number;
  vatCents: number | null;
  issuedOn: string;
  paidOn: string | null;
  supplier: string | null;
  invoiceNumber: string | null;
  /** Whose lessee bears it; `null` when the Unit Owner does. */
  lease: { id: string; lessee: { id: string; name: string } } | null;
  document: { name: string } | null;
  /** Only in the Expenses of the person who asks. */
  as?: "owner" | "lessee";
}

/** A Lease whose lessee may bear an Expense. */
export interface Bearer {
  id: string;
  unit: { id: string };
  lessee: { name: string };
}

interface Texts {
  t: T;
  locale: Locale;
}

/** The year of `?year=`, or the current one. */
export const yearOf = (value: string | string[] | undefined) =>
  typeof value === "string" && /^(19|20|21)\d\d$/.test(value)
    ? Number(value)
    : new Date().getFullYear();

const sum = (expenses: Expense[]) =>
  expenses.reduce((total, { amountCents }) => total + amountCents, 0);

function ExpenseFields({ t, expense, bearers }: { t: T; expense?: Expense; bearers: Bearer[] }) {
  const optional = (label: string) => `${label} (${t("common.optional")})`;
  const euros = { as: "euros", type: "number", step: "0.01", inputMode: "decimal" } as const;
  // The Lease it already names may have gone to a new owner with the Unit since.
  const known = expense?.lease && !bearers.some(({ id }) => id === expense.lease!.id);
  const leases: Omit<Bearer, "unit">[] = known ? [...bearers, expense.lease!] : bearers;
  return (
    <div className={styles.fields}>
      <Select
        label={t("expense.kind")}
        name="kind"
        defaultValue={expense?.kind}
        options={EXPENSE_KINDS.map((value) => ({ value, label: t(`expense.kind.${value}`) }))}
      />
      <Field
        label={t("expense.issued_on")}
        name="issuedOn"
        type="date"
        required
        defaultValue={expense?.issuedOn}
      />
      <Field
        {...euros}
        label={`${t("expense.amount")} (€)`}
        hint={t("expense.amount.hint")}
        name="amountCents"
        min="0.01"
        required
        defaultValue={expense && expense.amountCents / 100}
      />
      <Field
        {...euros}
        label={optional(`${t("expense.vat")} (€)`)}
        name="vatCents"
        min="0"
        defaultValue={expense?.vatCents == null ? undefined : expense.vatCents / 100}
      />
      <Field
        label={optional(t("expense.supplier"))}
        name="supplier"
        maxLength={120}
        defaultValue={expense?.supplier ?? undefined}
      />
      <Field
        label={optional(t("expense.invoice_number"))}
        name="invoiceNumber"
        maxLength={60}
        defaultValue={expense?.invoiceNumber ?? undefined}
      />
      <Field
        label={optional(t("expense.description"))}
        name="description"
        maxLength={500}
        defaultValue={expense?.description ?? undefined}
      />
      <Field
        label={optional(t("expense.paid_on"))}
        hint={t("expense.paid_on.hint")}
        name="paidOn"
        type="date"
        defaultValue={expense?.paidOn ?? undefined}
      />
      {leases.length > 0 && (
        <Select
          label={t("expense.borne_by")}
          hint={t("expense.borne_by.hint")}
          name="leaseId"
          defaultValue={expense?.lease?.id ?? ""}
          options={[
            { value: "", label: t("expense.borne_by.owner") },
            ...leases.map((lease) => ({ value: lease.id, label: lease.lessee.name })),
          ]}
        />
      )}
      <Field
        label={optional(t(expense?.document ? "expense.file.replace" : "expense.file"))}
        hint={t("expense.file.hint")}
        name={FILE_FIELD}
        type="file"
        accept={FILE_TYPES.join(",")}
      />
    </div>
  );
}

const fileMessages = (t: T) => ({
  invalid: t("expense.file.invalid"),
  failed: t("expense.file.failed"),
});

function ExpenseRow({
  t,
  locale,
  expense,
  bearers,
  canManage,
  showUnit,
}: Texts & { expense: Expense; bearers: Bearer[]; canManage: boolean; showUnit?: boolean }) {
  const action = `/organizations/${expense.organizationId}/expenses/${expense.id}`;
  const items: [string, string][] = [
    [t("expense.issued_on"), formatDay(locale, expense.issuedOn)],
    [
      t("expense.paid_on"),
      expense.paidOn ? formatDay(locale, expense.paidOn) : t("expense.pending"),
    ],
  ];
  if (expense.vatCents !== null)
    items.push([t("expense.vat"), formatEuros(locale, expense.vatCents)]);
  if (expense.supplier) items.push([t("expense.supplier"), expense.supplier]);
  if (expense.invoiceNumber) items.push([t("expense.invoice_number"), expense.invoiceNumber]);
  if (expense.lease && expense.as !== "lessee")
    items.push([t("expense.borne_by"), expense.lease.lessee.name]);
  return (
    <details className={styles.expense}>
      <summary className={styles.row}>
        <span>
          <strong>{t(`expense.kind.${expense.kind}`)}</strong>
          <br />
          <span className={styles.soft}>
            {[
              formatDay(locale, expense.issuedOn),
              showUnit && (expense.unit?.name ?? t("expense.whole_building")),
              expense.supplier,
            ]
              .filter(Boolean)
              .join(", ")}
          </span>
        </span>
        <span className={styles.amount}>
          <strong>{formatEuros(locale, expense.amountCents)}</strong>
          <br />
          <span className={styles.soft}>
            {t(expense.paidOn ? "expense.paid" : "expense.pending")}
          </span>
        </span>
      </summary>
      <div className={styles.group}>
        {expense.description && <p>{expense.description}</p>}
        <Facts items={items} />
        {expense.document && (
          <a href={`/api${action}/document`} download>
            {t("expense.download", { name: expense.document.name })}
          </a>
        )}
        {canManage && (
          <div className={styles.actions}>
            <Disclosure label={t("expense.edit")}>
              <ApiForm
                key={JSON.stringify(expense)}
                method="PUT"
                action={action}
                submit={t("common.save")}
                messages={formMessages(t)}
                file={fileMessages(t)}
              >
                <ExpenseFields t={t} expense={expense} bearers={bearers} />
              </ApiForm>
            </Disclosure>
            <Disclosure label={t("expense.delete")}>
              <ApiForm
                method="DELETE"
                action={action}
                submit={t("expense.delete.submit")}
                messages={formMessages(t)}
              >
                <p className={styles.soft}>{t("expense.delete.explain")}</p>
              </ApiForm>
            </Disclosure>
          </div>
        )}
      </div>
    </details>
  );
}

/** What a year cost, for whoever pays it: staff in admin, owners in web. */
export function YearExpenses(
  props: Texts & {
    /** Where new ones go. */
    place: { organizationId: string; buildingId: string; unitId?: string };
    year: number;
    expenses: Expense[];
    bearers?: Bearer[];
    canManage: boolean;
    /** The page, to go to another year of it. */
    path: string;
    /** Names the Unit of each one, in a list of several. */
    showUnit?: boolean;
  },
) {
  const { t, locale, place, year, expenses, canManage } = props;
  const bearersOf = (unitId?: string) =>
    (props.bearers ?? []).filter((lease) => lease.unit.id === unitId);
  const pending = expenses.filter((expense) => !expense.paidOn);
  const passedOn = expenses.filter((expense) => expense.lease);
  return (
    <section className={styles.panel} id="expenses">
      <div className={styles.titled}>
        <h2>{t("expense.title", { year: String(year) })}</h2>
        <nav className={styles.years} aria-label={t("expense.years")}>
          {[year - 1, year + 1].map((other) => (
            <a key={other} className={styles.quiet} href={`${props.path}?year=${other}#expenses`}>
              {other}
            </a>
          ))}
        </nav>
      </div>
      {expenses.length === 0 ? (
        <p>{t("expense.none")}</p>
      ) : (
        <>
          <Facts
            items={[
              [t("expense.total"), formatEuros(locale, sum(expenses))],
              [t("expense.total.pending"), formatEuros(locale, sum(pending))],
              ...(passedOn.length > 0
                ? [
                    [t("expense.total.lessee"), formatEuros(locale, sum(passedOn))] as [
                      string,
                      string,
                    ],
                  ]
                : []),
            ]}
          />
          <ul className={styles.list}>
            {expenses.map((expense) => (
              <li key={expense.id}>
                <ExpenseRow
                  t={t}
                  locale={locale}
                  expense={expense}
                  bearers={bearersOf(expense.unit?.id)}
                  canManage={canManage}
                  showUnit={props.showUnit}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {canManage && (
        <Disclosure label={t("expense.add")}>
          <ApiForm
            method="POST"
            action={`/organizations/${place.organizationId}/expenses`}
            submit={t("expense.add.submit")}
            messages={formMessages(t)}
            file={fileMessages(t)}
          >
            <input type="hidden" name="buildingId" value={place.buildingId} />
            {place.unitId && <input type="hidden" name="unitId" value={place.unitId} />}
            {!place.unitId && <p className={styles.soft}>{t("expense.add.building")}</p>}
            <ExpenseFields t={t} bearers={bearersOf(place.unitId)} />
          </ApiForm>
        </Disclosure>
      )}
    </section>
  );
}

/** What the lessee bears of a Lease. */
export function BorneExpenses({ t, locale, expenses }: Texts & { expenses: Expense[] }) {
  const pending = expenses.filter((expense) => !expense.paidOn);
  return (
    <section className={styles.panel}>
      <h2>{t("expense.borne")}</h2>
      {expenses.length === 0 ? (
        <p>{t("expense.borne.none")}</p>
      ) : (
        <>
          <Facts items={[[t("expense.total.pending"), formatEuros(locale, sum(pending))]]} />
          <ul className={styles.list}>
            {expenses.map((expense) => (
              <li key={expense.id}>
                <ExpenseRow
                  t={t}
                  locale={locale}
                  expense={expense}
                  bearers={[]}
                  canManage={false}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
