import nodemailer from "nodemailer";
import type { Env } from "../config/env.ts";

export interface Mailer {
  send(message: {
    to: string;
    subject: string;
    text: string;
    html: string;
    /** Extra headers, such as `X-Tower-Message-Id`. */
    headers?: Record<string, string>;
  }): Promise<void>;
}

/** SMTP mailer; Mailpit locally. */
export function createSmtpMailer(smtpUrl: string, from: string): Mailer {
  const transport = nodemailer.createTransport(smtpUrl);
  return {
    async send(message) {
      await transport.sendMail({ from, ...message });
    },
  };
}

/** Resend over its HTTP API (production). Uses fetch so no SDK is needed. */
export function createResendMailer(
  apiKey: string,
  from: string,
  fetchImpl: typeof fetch = fetch,
): Mailer {
  return {
    async send(message) {
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
          headers: message.headers,
        }),
      });
      if (!res.ok) throw new Error(`Resend rejected the email (${res.status})`);
    },
  };
}

/** Resend when an API key is configured, SMTP otherwise. */
export function createMailer(env: Pick<Env, "resendApiKey" | "smtpUrl" | "mailFrom">): Mailer {
  if (env.resendApiKey) return createResendMailer(env.resendApiKey, env.mailFrom);
  if (env.smtpUrl) return createSmtpMailer(env.smtpUrl, env.mailFrom);
  throw new Error("Configure RESEND_API_KEY or SMTP_URL");
}
