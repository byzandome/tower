"use client";

import { type BrowserErrorTracking, startErrorTracking } from "@tower/observability/browser";
import { useEffect } from "react";

/**
 * An effect, and not a script before the page: when a page fails on the server, its HTML is empty
 * and the configuration only arrives with what React renders.
 */
export function StartErrorTracking({ dsn, tunnel, release }: BrowserErrorTracking) {
  useEffect(() => startErrorTracking({ dsn, tunnel, release }), [dsn, tunnel, release]);
  return null;
}
