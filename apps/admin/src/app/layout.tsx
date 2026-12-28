import type { ReactNode } from "react";
import { localeOf, session, translator } from "@tower/zone";
import { Header } from "@tower/zone/ui";
import { Figtree } from "next/font/google";
import "./globals.css";

export const metadata = { title: "Tower" };

const figtree = Figtree({ subsets: ["latin"] });

export default async function Layout({ children }: { children: ReactNode }) {
  const current = await session();
  const locale = await localeOf(current);
  const t = translator(locale);
  return (
    <html lang={locale}>
      <body className={figtree.className}>
        {current.state === "signed-in" && (
          <Header t={t} home="/admin" other={{ href: "/", label: t("nav.client_area") }} />
        )}
        <main>{children}</main>
      </body>
    </html>
  );
}
