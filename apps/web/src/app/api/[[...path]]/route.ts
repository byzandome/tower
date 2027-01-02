import { withSecurityHeaders } from "@/server/http.ts";
import { gateway } from "@/server/instance.ts";

async function pass(request: Request) {
  return withSecurityHeaders(gateway().config, await gateway().api(request));
}

export const GET = pass;
export const HEAD = pass;
export const POST = pass;
export const PUT = pass;
export const PATCH = pass;
export const DELETE = pass;
