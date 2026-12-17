import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink } from "better-auth/plugins";
import type { Database } from "../db/client.ts";
import * as schema from "../db/schema/index.ts";
import type { Mailer } from "../mail/mailer.ts";

export interface AuthOptions {
  db: Database;
  mailer: Mailer;
  baseURL: string;
  secret: string;
  trustedOrigins: string[];
  passkeyRpId: string;
}

/**
 * One identity per Person (ADR 0006). There is no open sign-up: Persons enter through an
 * Invitation or an approved Access Request, which create the account server side.
 */
export function createAuth(options: AuthOptions) {
  const { db, mailer } = options;
  return betterAuth({
    baseURL: options.baseURL,
    secret: options.secret,
    trustedOrigins: options.trustedOrigins,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    advanced: { database: { generateId: "uuid" } },
    user: { modelName: "people" },
    session: { modelName: "sessions" },
    account: { modelName: "accounts" },
    verification: { modelName: "verifications" },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      sendResetPassword: async ({ user, url }) => {
        await mailer.send({ to: user.email, subject: "Reset your Tower password", text: url });
      },
    },
    emailVerification: {
      sendOnSignIn: true,
      sendVerificationEmail: async ({ user, url }) => {
        await mailer.send({ to: user.email, subject: "Verify your Tower email", text: url });
      },
    },
    plugins: [
      magicLink({
        disableSignUp: true,
        sendMagicLink: async ({ email, url }) => {
          await mailer.send({ to: email, subject: "Your Tower sign-in link", text: url });
        },
      }),
      passkey({
        rpID: options.passkeyRpId,
        rpName: "Tower",
        schema: { passkey: { modelName: "passkeys" } },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
