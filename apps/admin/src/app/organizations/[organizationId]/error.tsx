"use client";

import { LoadFailed } from "@tower/zone/load-failed";

/** Inside the Organization the menu stays. */
export default function PageError({ reset }: { reset: () => void }) {
  return <LoadFailed retry={reset} />;
}
