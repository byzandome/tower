"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";

/** A place in the menu; its window is lit while the visitor is there. */
export function NavLink(props: { href: string; exact?: boolean; children: ReactNode }) {
  const path = usePathname();
  const here = path === props.href || (!props.exact && path.startsWith(`${props.href}/`));
  const link = useRef<HTMLAnchorElement>(null);
  // On a phone the menu is a row that scrolls, and this place may be out of sight.
  useEffect(() => {
    if (here) link.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [here]);
  return (
    <Link ref={link} href={props.href} aria-current={here ? "page" : undefined}>
      {props.children}
    </Link>
  );
}
