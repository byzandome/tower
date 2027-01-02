"use client";

import { LoadFailed } from "@/shared/ui/load-failed.tsx";

export default function PageError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <LoadFailed error={error} retry={reset} />;
}
