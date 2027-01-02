import { NextResponse } from "next/server";
import { gateway } from "./server/instance.ts";
import { withSecurityHeaders } from "./server/http.ts";

/** The security headers of every page and file. `next.config.ts` would fix them while building. */
export function proxy() {
  return withSecurityHeaders(gateway().config, NextResponse.next());
}

// Not `/api`: a proxy buffers the body and cuts it at its limit without a word. Its handler adds them.
export const config = { matcher: "/((?!api(?:/|$)).*)" };
