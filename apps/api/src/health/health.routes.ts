import { type Route, route } from "../http/router.ts";

export const healthRoutes = (): Route[] => [
  route({ method: "GET", path: "/health", anonymous: true, handler: () => ({ status: "ok" }) }),
];
