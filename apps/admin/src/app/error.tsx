"use client";

import { LoadFailed } from "@tower/zone/load-failed";

export default function PageError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main>
      <LoadFailed error={error} retry={reset} />
    </main>
  );
}
