import { localeOf, session, translator } from "@tower/zone";
import { styles } from "@tower/zone/ui";

export default async function NotFound() {
  const t = translator(await localeOf(await session()));
  return (
    <div className={styles.group}>
      <h1>{t("common.not_found.title")}</h1>
      <p>{t("common.not_found.body")}</p>
    </div>
  );
}
