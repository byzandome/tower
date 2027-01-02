import { gateway } from "@/server/instance.ts";

export const GET = (request: Request) => gateway().callback(request);
