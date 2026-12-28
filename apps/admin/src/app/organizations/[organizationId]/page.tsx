import { ApiForm, Disclosure, Field, formMessages, Select, styles } from "@tower/zone/ui";
import Link from "next/link";
import { type Building, workplace } from "../../../lib/workplace.ts";

type Props = { params: Promise<{ organizationId: string }> };

export default async function Buildings({ params }: Props) {
  const { organizationId } = await params;
  const { organization, can, read, t } = await workplace(organizationId);
  const buildings = await read<Building[]>("/buildings");
  return (
    <div className={styles.stack}>
      <div className={styles.heading}>
        <h1>{t("buildings.title")}</h1>
        <p className={styles.soft}>{organization.name}</p>
      </div>
      {buildings.length === 0 && <p>{t("buildings.empty")}</p>}
      <ul className={styles.list}>
        {buildings.map((building) => (
          <li key={building.id}>
            <Link
              className={styles.row}
              href={`/organizations/${organizationId}/buildings/${building.id}`}
            >
              <strong>{building.name}</strong>
              <span className={styles.soft}>{t(`buildings.type.${building.type}`)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {can("buildings.manage") && (
        <Disclosure label={t("buildings.add")}>
          <ApiForm
            method="POST"
            action={`/organizations/${organizationId}/buildings`}
            submit={t("buildings.add")}
            messages={formMessages(t, "buildings.conflict")}
          >
            <div className={styles.fields}>
              <Field label={t("common.name")} name="name" required maxLength={120} />
              <Select
                label={t("buildings.type")}
                name="type"
                options={(["residential", "office"] as const).map((value) => ({
                  value,
                  label: t(`buildings.type.${value}`),
                }))}
              />
              <Field
                label={t("buildings.time_zone")}
                name="timeZone"
                required
                defaultValue="Europe/Madrid"
              />
            </div>
          </ApiForm>
        </Disclosure>
      )}
    </div>
  );
}
