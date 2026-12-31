import type { ReactNode } from "react";
import { load, localeOf, type Organization, session, translator } from "@tower/zone";
import { ErrorTracking, Header } from "@tower/zone/ui";
import { Figtree } from "next/font/google";
import "./globals.css";

export const metadata = { title: "Tower" };

const figtree = Figtree({ subsets: ["latin"] });

export default async function Layout({ children }: { children: ReactNode }) {
  const current = await session();
  const locale = await localeOf(current);
  const t = translator(locale);
  const staff =
    current.state === "signed-in" &&
    (await load<Organization[]>("/me/organizations", "/")).length > 0;
  return (
    <html lang={locale}>
      <body className={figtree.className}>
        {(current.state === "signed-in" || current.state === "no-person") && (
          <Header
            t={t}
            home="/"
            other={staff ? { href: "/admin", label: t("nav.admin") } : undefined}
          />
        )}
        <ErrorTracking />
        <main>{children}</main>
      </body>
    </html>
  );
}
