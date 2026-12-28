import { type Route, route } from "../http/router.ts";

export const healthRoutes = (): Route[] => [
  route({ method: "GET", path: "/health", anonymous: true, handler: () => ({ status: "ok" }) }),
  // Temporary: fails on purpose to check that error tracking receives it. Remove after the check.
  route({
    method: "GET",
    path: "/debug/error",
    anonymous: true,
    rateLimit: [{ name: "debug-error", limit: 5, windowSeconds: 3600 }],
    handler: () => {
      throw new Error("Error tracking test: thrown on purpose by GET /debug/error");
    },
  }),
];
