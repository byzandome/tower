"use client";

import { LoadFailed } from "@/shared/ui/load-failed.tsx";

/** Inside the Organization the menu stays. */
export default function PageError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <LoadFailed error={error} retry={reset} />;
}
