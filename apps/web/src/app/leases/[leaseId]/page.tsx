import { load, localeOf, session, translator } from "@tower/zone";
import {
  ApiForm,
  Disclosure,
  Field,
  formMessages,
  type Lease,
  LeaseFacts,
  styles,
} from "@tower/zone/ui";
import { notFound } from "next/navigation";

type Props = { params: Promise<{ leaseId: string }> };

/** The Lease as the lessee sees it. */
export default async function RentedUnit({ params }: Props) {
  const { leaseId } = await params;
  const leases = await load<Lease[]>("/me/leases", `/leases/${leaseId}`);
  const lease = leases.find(({ id, as }) => id === leaseId && as === "lessee");
  if (!lease) notFound();
  const locale = await localeOf(await session());
  const t = translator(locale);
  return (
    <div className={styles.stack}>
      <div className={styles.heading}>
        <h1>{lease.unit.name}</h1>
        <p>{lease.unit.building.name}</p>
      </div>
      <section className={styles.panel}>
        <div>
          <h2>{t("lease.title")}</h2>
          <p className={styles.soft}>{t(`lease.state.${lease.state}`)}</p>
        </div>
        <LeaseFacts
          t={t}
          locale={locale}
          lease={lease}
          landlord={lease.landlord?.name ?? lease.organization.name}
        />
      </section>
      {lease.state !== "ended" && (
        <Disclosure label={t("home.live_with")}>
          <ApiForm
            method="POST"
            action={`/organizations/${lease.organizationId}/client-accounts/${lease.lessee.id}/invitations`}
            submit={t("home.live_with.submit")}
            messages={formMessages(t, "party.joined", "party.sent")}
          >
            <p className={styles.soft}>{t("home.live_with.explain")}</p>
            <Field label={t("common.email")} name="email" type="email" required />
          </ApiForm>
        </Disclosure>
      )}
    </div>
  );
}
