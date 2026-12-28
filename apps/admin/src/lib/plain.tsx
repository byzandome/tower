import { localeOf, session, translator } from "@tower/zone";
import { Header } from "@tower/zone/ui";
import type { ReactNode } from "react";

/** The pages outside an Organization, which have no menu. */
export async function Plain({ children }: { children: ReactNode }) {
  const current = await session();
  const t = translator(await localeOf(current));
  return (
    <>
      {current.state === "signed-in" && (
        <Header t={t} home="/admin" other={{ href: "/", label: t("nav.client_area") }} />
      )}
      <main>{children}</main>
    </>
  );
}
