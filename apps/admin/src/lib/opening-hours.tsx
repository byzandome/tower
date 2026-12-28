import type { Locale } from "@tower/zone";
import {
  ApiForm,
  Disclosure,
  Field,
  formatDay,
  formMessages,
  styles,
  type T,
} from "@tower/zone/ui";
import type { BuildingDetail } from "./workplace.ts";

export { OpeningHours } from "./hours-form.tsx";

/** The days a Building does not open although its week says so. */
export function Closures(props: {
  t: T;
  locale: Locale;
  action: string;
  building: BuildingDetail;
  canManage: boolean;
}) {
  const { t, locale, action, building, canManage } = props;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: building.timeZone }).format(
    new Date(),
  );
  const ahead = building.closures.filter(({ day }) => day >= today);
  return (
    <section className={styles.panel}>
      <h2>{t("closures.title")}</h2>
      {ahead.length === 0 ? (
        <p>{t("closures.none")}</p>
      ) : (
        <ul className={styles.list}>
          {ahead.map(({ id, day, reason }) => (
            <li key={id} className={styles.row}>
              <span>
                <strong>{formatDay(locale, day)}</strong>
                {reason && (
                  <>
                    <br />
                    {reason}
                  </>
                )}
              </span>
              {canManage && (
                <ApiForm
                  method="DELETE"
                  action={`${action}/${id}`}
                  submit={t("closures.remove")}
                  messages={formMessages(t)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <Disclosure label={t("closures.add")}>
          <ApiForm
            method="POST"
            action={action}
            submit={t("closures.add")}
            messages={formMessages(t, "closures.conflict")}
          >
            <div className={styles.fields}>
              <Field label={t("closures.day")} name="day" type="date" min={today} required />
              <Field
                label={`${t("closures.reason")} (${t("common.optional")})`}
                name="reason"
                maxLength={200}
              />
            </div>
            <p className={styles.soft}>{t("closures.explain")}</p>
          </ApiForm>
        </Disclosure>
      )}
    </section>
  );
}
