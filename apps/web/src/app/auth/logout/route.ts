import { gateway } from "@/server/instance.ts";

export const POST = (request: Request) => gateway().logout(request);
