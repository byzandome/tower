import {
  ApiForm,
  Disclosure,
  type Expense,
  Facts,
  formMessages,
  type Lease,
  Party,
  partyLabels,
  ResendInvitation,
  styles,
  type Unit,
  UnitLeases,
  YearExpenses,
  yearOf,
} from "@tower/zone/ui";
import Link from "next/link";
import { UnitFields } from "../../../../../lib/unit-fields.tsx";
import { type Building, type Floor, workplace } from "../../../../../lib/workplace.ts";

type Props = {
  params: Promise<{ organizationId: string; unitId: string }>;
  searchParams: Promise<{ year?: string | string[] }>;
};

export default async function UnitPage({ params, searchParams }: Props) {
  const year = yearOf((await searchParams).year);
  const { organizationId, unitId } = await params;
  const { organization, can, read, locale, t } = await workplace(
    organizationId,
    `/units/${unitId}`,
  );
  const unit = await read<Unit>(`/units/${unitId}`);
  const owner = unit.ownerAccount;
  const [building, leases, accounts, expenses] = await Promise.all([
    read<Building & { floors: Floor[] }>(`/buildings/${unit.buildingId}`),
    can("leases.view") ? read<Lease[]>(`/leases?unitId=${unitId}`) : [],
    can("client_accounts.view") ? read<{ id: string; name: string }[]>("/client-accounts") : [],
    can("expenses.view") ? read<Expense[]>(`/expenses?unitId=${unitId}&year=${year}`) : [],
  ]);
  const path = `/organizations/${organizationId}/units/${unitId}`;
  const floor = building.floors.find(({ id }) => id === unit.floorId);

  return (
    <div className={styles.stack}>
      <div className={styles.heading}>
        <p>
          <Link
            className={styles.quiet}
            href={`/organizations/${organizationId}/buildings/${building.id}`}
          >
            {building.name}
          </Link>
        </p>
        <h1>{unit.name}</h1>
      </div>
      <Facts
        items={[
          [t("units.kind"), t(`units.kind.${unit.kind}`)],
          [t("units.floor"), floor?.name ?? t("floors.none")],
          ...(unit.cadastralReference
            ? [[t("units.cadastral"), unit.cadastralReference] as [string, string]]
            : []),
        ]}
      />

      <div className={styles.columns}>
        {!owner && can("leases.view") && (
          <UnitLeases
            t={t}
            locale={locale}
            unit={unit}
            leases={leases}
            accounts={accounts}
            canManage={can("leases.manage")}
          />
        )}
        <section className={styles.panel}>
          <h2>{t("owner.title")}</h2>
          {owner ? (
            <>
              <h3>{owner.name}</h3>
              <p className={styles.soft}>{t("owner.private")}</p>
            </>
          ) : (
            <p>{t("owner.organization", { organization: organization.name })}</p>
          )}
          {can("units.manage") && (
            <div className={styles.actions}>
              {owner && !owner.joined && (
                <ResendInvitation t={t} action={`${path}/owner/invitations`} />
              )}
              <Disclosure label={t("owner.sell")}>
                <ApiForm
                  key={owner?.id}
                  method="PUT"
                  action={`${path}/owner`}
                  submit={t("owner.sell.submit")}
                  messages={formMessages(t, "owner.conflict")}
                >
                  {!owner && <p className={styles.soft}>{t("owner.sell.explain")}</p>}
                  <Party
                    title={t("owner.title")}
                    person="buyer"
                    account="ownerAccountId"
                    accounts={accounts.filter(({ id }) => id !== owner?.id)}
                    labels={partyLabels(t)}
                  />
                </ApiForm>
              </Disclosure>
              {owner && (
                <Disclosure label={t("owner.take_back", { organization: organization.name })}>
                  <ApiForm
                    method="PUT"
                    action={`${path}/owner`}
                    body={{ ownerAccountId: null }}
                    submit={t("owner.take_back.submit")}
                    messages={formMessages(t, "owner.conflict")}
                  />
                </Disclosure>
              )}
            </div>
          )}
        </section>
      </div>

      {/* After a sale, the Organization keeps what it recorded before, and adds no more. */}
      {can("expenses.view") && (!owner || expenses.length > 0) && (
        <YearExpenses
          t={t}
          locale={locale}
          place={{ organizationId, buildingId: building.id, unitId }}
          year={year}
          expenses={expenses}
          bearers={leases}
          canManage={can("expenses.manage") && !owner}
          path={`/admin${path}`}
        />
      )}

      {can("units.manage") && (
        <Disclosure label={t("units.edit")}>
          <ApiForm
            method="PUT"
            action={path}
            submit={t("common.save")}
            messages={formMessages(t, "units.conflict")}
          >
            <div className={styles.fields}>
              <UnitFields t={t} floors={building.floors} unit={unit} />
            </div>
          </ApiForm>
        </Disclosure>
      )}
    </div>
  );
}
