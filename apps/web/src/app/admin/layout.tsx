import type { ReactNode } from "react";
import { localeOf, session } from "@/shared";
import { ErrorTracking } from "@/shared/ui";
import { Geist } from "next/font/google";
import "./globals.css";

export const metadata = { title: "Tower" };

const geist = Geist({ subsets: ["latin"] });

export default async function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang={await localeOf(await session())}>
      <body className={geist.className}>
        <ErrorTracking />
        {children}
      </body>
    </html>
  );
}
