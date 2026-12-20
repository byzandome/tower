import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink } from "better-auth/plugins";
import type { Database } from "../db/client.ts";
import * as schema from "../db/schema/index.ts";
import type { Messages } from "../messages/messages.ts";

export interface AuthOptions {
  db: Database;
  messages: Messages;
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
  const { db, messages } = options;
  return betterAuth({
    baseURL: options.baseURL,
    secret: options.secret,
    trustedOrigins: options.trustedOrigins,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    advanced: { database: { generateId: "uuid" } },
    user: {
      modelName: "people",
      // The language of the Person; it is changed through `PUT /me/locale`, never at sign-up.
      additionalFields: {
        locale: { type: "string", required: false, defaultValue: "en", input: false },
      },
    },
    session: { modelName: "sessions" },
    account: { modelName: "accounts" },
    verification: { modelName: "verifications" },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      sendResetPassword: async ({ user, url }) => {
        await messages.sendEmail({
          kind: "auth.reset_password",
          to: { personId: user.id },
          params: { link: url },
        });
      },
    },
    emailVerification: {
      sendOnSignIn: true,
      sendVerificationEmail: async ({ user, url }) => {
        await messages.sendEmail({
          kind: "auth.verify_email",
          to: { personId: user.id },
          params: { link: url },
        });
      },
    },
    plugins: [
      magicLink({
        disableSignUp: true,
        sendMagicLink: async ({ email, url }) => {
          await messages.sendEmail({
            kind: "auth.magic_link",
            to: { email },
            params: { link: url },
          });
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
