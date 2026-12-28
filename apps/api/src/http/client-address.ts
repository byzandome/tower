import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Who is asking. The shell names its visitor in `x-tower-client` as `address;signature`, which
 * arrives as sent even through a proxy that writes `X-Forwarded-For` again. Without a signature
 * made with our secret, the header means nothing.
 */
export function clientAddress(
  headers: Headers,
  socketAddress: string,
  trust: { trustProxy: boolean; clientAddressSecret?: string },
): string {
  const signed = headers.get("x-tower-client");
  if (signed && trust.clientAddressSecret) {
    const [address = "", signature = ""] = signed.split(";");
    const expected = createHmac("sha256", trust.clientAddressSecret).update(address).digest();
    const given = Buffer.from(signature, "base64url");
    if (address && given.length === expected.length && timingSafeEqual(given, expected))
      return address;
  }
  if (!trust.trustProxy) return socketAddress;
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || socketAddress;
}
