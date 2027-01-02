import { join } from "node:path";
import type { NextConfig } from "next";

export default {
  output: "standalone",
  outputFileTracingRoot: join(import.meta.dirname, "../.."),
  poweredByHeader: false,
  transpilePackages: ["@tower/observability"],
  // For error tracking to show our code. The image keeps the maps, but does not serve them.
  productionBrowserSourceMaps: true,
  // `bun check` checks the whole workspace.
  typescript: { ignoreBuildErrors: true },
} satisfies NextConfig;
