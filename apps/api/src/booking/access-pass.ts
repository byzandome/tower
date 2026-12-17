import { createHmac, timingSafeEqual } from "node:crypto";

/** How long a displayed code stays valid; the app asks for a fresh one when it expires. */
export const PASS_TTL_MS = 5 * 60 * 1000;
/** Reception may admit someone this long before their Reservation starts. */
export const EARLY_ENTRY_MS = 15 * 60 * 1000;

interface Payload {
  r: string;
  o: string;
  exp: number;
}

const b64 = (value: string | Buffer) => Buffer.from(value).toString("base64url");
const mac = (secret: string, body: string) =>
  createHmac("sha256", `access-pass:${secret}`).update(body).digest();

/** A signed, short-lived code that proves one Reservation. Shown as a QR by the client. */
export function signAccessPass(
  secret: string,
  reservationId: string,
  organizationId: string,
  expiresAt: number,
) {
  const body = b64(
    JSON.stringify({ r: reservationId, o: organizationId, exp: expiresAt } satisfies Payload),
  );
  return `${body}.${b64(mac(secret, body))}`;
}

/** Returns the claims, or null when the code is malformed, forged or expired. */
export function verifyAccessPass(secret: string, code: string, now = Date.now()) {
  const [body, signature, extra] = code.split(".");
  if (!body || !signature || extra !== undefined) return null;
  const expected = mac(secret, body);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as Payload;
    if (typeof payload.exp !== "number" || payload.exp < now) return null;
    return { reservationId: payload.r, organizationId: payload.o, expiresAt: payload.exp };
  } catch {
    return null;
  }
}
