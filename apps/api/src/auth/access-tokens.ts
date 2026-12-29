import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { z } from "zod";
import { UnauthorizedException } from "../http/errors.ts";

/** Who Keycloak says is calling. It says nothing about what they may do in Tower. */
export interface Identity {
  /** The stable id of the Keycloak account; emails can change, this cannot. */
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string;
  expiresAt: Date;
  /** The Keycloak session the token belongs to. */
  sessionId?: string;
}

const claims = z.object({
  sub: z.string().min(1),
  exp: z.number(),
  email: z.string().min(1),
  email_verified: z.boolean().default(false),
  name: z.string().optional(),
  sid: z.string().optional(),
});

// These say that the keys could not be read, not that the token is bad.
const PROVIDER_FAILURES = new Set(["ERR_JOSE_GENERIC", "ERR_JWKS_TIMEOUT", "ERR_JWKS_INVALID"]);

/** Validates Keycloak access tokens locally, with the realm's cached public keys (ADR 0018). */
export class AccessTokens {
  private readonly keys: ReturnType<typeof createRemoteJWKSet>;

  constructor(private readonly options: { issuer: string; audience: string; jwksUri: string }) {
    this.keys = createRemoteJWKSet(new URL(options.jwksUri));
  }

  /** The caller's identity; answers 401 when the token is missing or not valid for this API. */
  async identify(request: Request): Promise<Identity> {
    const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!token) throw new UnauthorizedException();
    const parsed = claims.safeParse(await this.verify(token));
    if (!parsed.success) throw new UnauthorizedException();
    const { sub, exp, email, email_verified: emailVerified, name, sid } = parsed.data;
    return {
      subject: sub,
      email: email.trim().toLowerCase(),
      emailVerified,
      name: name?.trim() || email,
      expiresAt: new Date(exp * 1000),
      sessionId: sid,
    };
  }

  private async verify(token: string) {
    try {
      const { payload } = await jwtVerify(token, this.keys, {
        issuer: this.options.issuer,
        audience: this.options.audience,
        algorithms: ["RS256"],
        clockTolerance: 5,
      });
      return payload;
    } catch (error) {
      if (error instanceof errors.JOSEError && !PROVIDER_FAILURES.has(error.code))
        throw new UnauthorizedException();
      throw error;
    }
  }
}
