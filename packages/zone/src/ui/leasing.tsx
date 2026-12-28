import type { Locale } from "../translate.ts";
import { ApiForm } from "./api-form.tsx";
import { Disclosure, Facts, Field, formMessages, Select, type T } from "./kit.tsx";
import { Party } from "./party.tsx";
import styles from "./ui.module.css";

export const UNIT_KINDS = ["home", "office", "retail", "parking", "storage"] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];
const LEASE_KINDS = ["primary_home", "seasonal", "commercial", "other"] as const;

export interface Unit {
  id: string;
  organizationId: string;
  buildingId: string;
  floorId: string | null;
  name: string;
  kind: UnitKind;
  cadastralReference: string | null;
  ownerAccount: { id: string; name: string; joined?: boolean } | null;
}

export interface Lease {
  id: string;
  organizationId: string;
  organization: { id: string; name: string };
  unit: { id: string; name: string; kind: UnitKind; building: { id: string; name: string } };
  kind: (typeof LEASE_KINDS)[number];
  startsOn: string;
  endsOn: string | null;
  endedOn: string | null;
  state: "upcoming" | "in_force" | "ended";
  /** `null` is the Organization itself. */
  landlord: { id: string; name: string } | null;
  lessee: { id: string; name: string; joined: boolean };
  rentCents: number;
  depositCents: number;
  /** Only in the leases of the person who asks. */
  as?: "landlord" | "lessee";
}

interface Texts {
  t: T;
  locale: Locale;
}

/** A calendar day, which has no time zone: read and written as UTC so it never moves. */
export const formatDay = (locale: Locale, day: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`),
  );

export const formatEuros = (locale: Locale, cents: number) =>
  new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "EUR",
    // Spanish leaves out the separator below 10,000, which is hard to compare in a column.
    useGrouping: "always",
  }).format(cents / 100);

/** The window of a Unit: lit while someone leases it, dark when vacant, shut when sold. */
export function Window({ state }: { state: "lit" | "dark" | "shut" }) {
  return <span aria-hidden="true" className={`${styles.window} ${styles[state]}`} />;
}

export const partyLabels = (t: T) => ({
  new: t("party.new"),
  explain: t("party.new.explain"),
  existing: t("party.existing"),
  account: t("party.account"),
  name: t("common.name"),
  email: t("common.email"),
});

export function ResendInvitation({ t, action }: { t: T; action: string }) {
  return (
    <>
      <p className={styles.soft}>{t("party.not_joined")}</p>
      <Disclosure label={t("party.resend")}>
        <ApiForm
          method="POST"
          action={action}
          submit={t("party.resend")}
          messages={formMessages(t, "party.joined", "party.sent")}
        >
          <Field label={t("common.email")} name="email" type="email" required />
        </ApiForm>
      </Disclosure>
    </>
  );
}

export function LeaseFacts({
  t,
  locale,
  lease,
  landlord,
}: Texts & {
  lease: Lease;
  /** Who leases it out, for whoever does not know. */ landlord?: string;
}) {
  return (
    <Facts
      items={[
        [t("lease.rent"), formatEuros(locale, lease.rentCents)],
        [t("lease.deposit"), formatEuros(locale, lease.depositCents)],
        [t("lease.starts_on"), formatDay(locale, lease.startsOn)],
        lease.endedOn
          ? [t("lease.ended_on"), formatDay(locale, lease.endedOn)]
          : [
              t("lease.ends_on"),
              lease.endsOn ? formatDay(locale, lease.endsOn) : t("lease.ends_on.none"),
            ],
        [t("lease.kind"), t(`lease.kind.${lease.kind}`)],
        ...(landlord ? [[t("lease.landlord"), landlord] as [string, string]] : []),
      ]}
    />
  );
}

function Terms({ t, lease, kind }: { t: T; lease?: Lease; kind?: Lease["kind"] }) {
  const euros = {
    as: "euros",
    type: "number",
    min: 0,
    step: "0.01",
    inputMode: "decimal",
  } as const;
  return (
    <>
      <Field
        {...euros}
        label={`${t("lease.rent")} (€)`}
        name="rentCents"
        required
        defaultValue={lease && lease.rentCents / 100}
      />
      <Field
        {...euros}
        label={`${t("lease.deposit")} (€)`}
        name="depositCents"
        defaultValue={lease && lease.depositCents / 100}
      />
      <Select
        label={t("lease.kind")}
        name="kind"
        defaultValue={lease?.kind ?? kind}
        options={LEASE_KINDS.map((value) => ({ value, label: t(`lease.kind.${value}`) }))}
      />
      <Field
        label={`${t("lease.ends_on")} (${t("common.optional")})`}
        hint={t("lease.ends_on.hint")}
        name="endsOn"
        type="date"
        defaultValue={lease?.endsOn ?? undefined}
      />
    </>
  );
}

const usualLease: Record<UnitKind, Lease["kind"]> = {
  home: "primary_home",
  office: "commercial",
  retail: "commercial",
  parking: "other",
  storage: "other",
};

/** Everything the landlord of a Unit sees and does with its Leases: staff in admin, owners in web. */
export function UnitLeases(
  props: Texts & {
    unit: Pick<Unit, "id" | "organizationId" | "kind">;
    leases: Lease[];
    /** Accounts it can be leased to without inviting anyone. */
    accounts: { id: string; name: string }[];
    canManage: boolean;
  },
) {
  const { t, locale, unit, canManage } = props;
  const organization = `/organizations/${unit.organizationId}`;
  const current = props.leases.filter((lease) => lease.state !== "ended").reverse();
  const past = props.leases.filter((lease) => lease.state === "ended");
  // While a Lease has no last day, no other fits after it.
  const open = current.every((lease) => lease.endedOn !== null);
  return (
    <section className={styles.panel}>
      <h2>{t("lease.title")}</h2>
      {current.length === 0 && <p>{t("lease.none")}</p>}
      {current.map((lease) => (
        <article key={lease.id} className={styles.group}>
          <div>
            <h3>{lease.lessee.name}</h3>
            <p className={styles.soft}>{t(`lease.state.${lease.state}`)}</p>
          </div>
          <LeaseFacts t={t} locale={locale} lease={lease} />
          {canManage && (
            <div className={styles.actions}>
              {!lease.lessee.joined && (
                <ResendInvitation t={t} action={`${organization}/leases/${lease.id}/invitations`} />
              )}
              <Disclosure label={t("lease.edit")}>
                <ApiForm
                  key={JSON.stringify([
                    lease.kind,
                    lease.endsOn,
                    lease.rentCents,
                    lease.depositCents,
                  ])}
                  method="PUT"
                  action={`${organization}/leases/${lease.id}`}
                  submit={t("common.save")}
                  messages={formMessages(t)}
                >
                  <div className={styles.fields}>
                    <Terms t={t} lease={lease} />
                  </div>
                </ApiForm>
              </Disclosure>
              <Disclosure label={t("lease.end")}>
                <ApiForm
                  method="POST"
                  action={`${organization}/leases/${lease.id}/end`}
                  submit={t("lease.end")}
                  messages={formMessages(t, "lease.end.conflict")}
                >
                  <p className={styles.soft}>{t("lease.end.explain")}</p>
                  <Field
                    label={t("lease.ended_on")}
                    name="endedOn"
                    type="date"
                    required
                    min={lease.startsOn}
                    defaultValue={lease.endedOn ?? lease.endsOn ?? undefined}
                  />
                </ApiForm>
              </Disclosure>
            </div>
          )}
        </article>
      ))}
      {canManage && open && (
        <Disclosure label={t(current.length > 0 ? "lease.add_next" : "lease.add")}>
          <ApiForm
            method="POST"
            action={`${organization}/units/${unit.id}/leases`}
            submit={t("lease.create")}
            messages={formMessages(t, "lease.create.conflict")}
          >
            <Party
              title={t("lease.lessee")}
              person="lessee"
              account="lesseeAccountId"
              accounts={props.accounts}
              labels={partyLabels(t)}
            />
            <div className={styles.fields}>
              <Field label={t("lease.starts_on")} name="startsOn" type="date" required />
              <Terms t={t} kind={usualLease[unit.kind]} />
            </div>
          </ApiForm>
        </Disclosure>
      )}
      {past.length > 0 && (
        <div>
          <h3>{t("lease.past")}</h3>
          <ul className={styles.list}>
            {past.map((lease) => (
              <li key={lease.id} className={styles.row}>
                <span>{lease.lessee.name}</span>
                <span className={styles.soft}>
                  {`${formatDay(locale, lease.startsOn)} – ${formatDay(locale, lease.endedOn!)}, `}
                  {t("lease.per_month", { amount: formatEuros(locale, lease.rentCents) })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
