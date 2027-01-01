import { join } from "node:path";
import type { NextConfig } from "next";

export default {
  // Pages and files of this zone; the shell sends this prefix here.
  basePath: "/admin",
  output: "standalone",
  outputFileTracingRoot: join(import.meta.dirname, "../.."),
  poweredByHeader: false,
  transpilePackages: ["@tower/observability", "@tower/zone"],
  // For error tracking to show our code: Temps takes the maps from the image.
  productionBrowserSourceMaps: true,
  // `bun check` checks the whole workspace.
  typescript: { ignoreBuildErrors: true },
} satisfies NextConfig;
