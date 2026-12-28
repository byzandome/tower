"use client";

import { LoadFailed } from "@tower/zone/load-failed";

export default function PageError({ reset }: { reset: () => void }) {
  return (
    <main>
      <LoadFailed retry={reset} />
    </main>
  );
}
