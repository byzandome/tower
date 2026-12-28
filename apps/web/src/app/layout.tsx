import type { ReactNode } from "react";
import { localeOf, session } from "@tower/zone";
import "./globals.css";

export const metadata = { title: "Tower" };

export default async function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang={await localeOf(await session())}>
      <body>
        <main>{children}</main>
      </body>
    </html>
  );
}
