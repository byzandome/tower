import type { ReactNode } from "react";
import { localeOf, session } from "@tower/zone";
import { ErrorTracking } from "@tower/zone/ui";
import { Figtree } from "next/font/google";
import "./globals.css";

export const metadata = { title: "Tower" };

const figtree = Figtree({ subsets: ["latin"] });

export default async function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang={await localeOf(await session())}>
      <body className={figtree.className}>
        <ErrorTracking />
        {children}
      </body>
    </html>
  );
}
