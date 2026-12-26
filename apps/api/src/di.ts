import { InjectionToken } from "@needle-di/core";
import type { AccessTokens } from "./auth/access-tokens.ts";
import type { Env } from "./config/env.ts";
import type { Database } from "./db/client.ts";
import type { Mailer } from "./mail/mailer.ts";
import type { PushProvider } from "./notifications/push-provider.ts";

/** What is not a class needs a token: the container looks it up by this value. */
export const DB = new InjectionToken<Database>("Database");
export const ENV = new InjectionToken<Env>("Env");
export const MAILER = new InjectionToken<Mailer>("Mailer");
export const PUSH_PROVIDER = new InjectionToken<PushProvider>("PushProvider");
export const ACCESS_TOKENS = new InjectionToken<AccessTokens>("AccessTokens");
