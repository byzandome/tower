import { join } from "node:path";
import type { NextConfig } from "next";

export default {
  // Its files share the domain with the other zones; the shell sends this prefix here.
  assetPrefix: "/web-static",
  output: "standalone",
  outputFileTracingRoot: join(import.meta.dirname, "../.."),
  poweredByHeader: false,
  transpilePackages: ["@tower/zone"],
  // `bun check` checks the whole workspace.
  typescript: { ignoreBuildErrors: true },
} satisfies NextConfig;
