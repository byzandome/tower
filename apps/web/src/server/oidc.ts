import * as client from "openid-client";
import type { Config } from "./config.ts";

export interface Tokens {
  access: string;
  refresh: string;
  /** Only to sign out of Keycloak without asking. */
  id: string;
}

export interface Grant {
  tokens: Tokens;
  accessExpiresAt: Date;
  /** When the refresh token stops working, so the session is over. */
  expiresAt: Date;
}

/** Keycloak ended the session: signed out, expired or the refresh token was already used. */
export class SessionEnded extends Error {}

/** Signs people in with Keycloak, as a client that keeps a secret (ADR 0030). */
export class Oidc {
  #discovered?: Promise<client.Configuration>;

  constructor(private readonly config: Config) {}

  #configuration() {
    const { oidcIssuer, clientId, clientSecret } = this.config;
    // A failed discovery is not kept: Keycloak may only be starting.
    return (this.#discovered ??= client
      .discovery(oidcIssuer, clientId, undefined, client.ClientSecretPost(clientSecret), {
        timeout: 10,
        execute: oidcIssuer.protocol === "http:" ? [client.allowInsecureRequests] : [],
      })
      .catch((error: unknown) => {
        this.#discovered = undefined;
        throw error;
      }));
  }

  /** `action` is something Keycloak does to the account on the way, such as a new password. */
  async begin(action?: string) {
    const configuration = await this.#configuration();
    const verifier = client.randomPKCECodeVerifier();
    const state = client.randomState();
    const nonce = client.randomNonce();
    const url = client.buildAuthorizationUrl(configuration, {
      redirect_uri: new URL("/auth/callback", this.config.appUrl).href,
      scope: "openid",
      state,
      nonce,
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      ...(action ? { kc_action: action } : {}),
    });
    return { url, verifier, state, nonce };
  }

  /** `search` is the query Keycloak came back with. */
  async finish(search: string, login: { verifier: string; state: string; nonce: string }) {
    const response = await client.authorizationCodeGrant(
      await this.#configuration(),
      new URL(`/auth/callback${search}`, this.config.appUrl),
      {
        pkceCodeVerifier: login.verifier,
        expectedState: login.state,
        expectedNonce: login.nonce,
        idTokenExpected: true,
      },
    );
    return grant(response);
  }

  async refresh(tokens: Tokens): Promise<Grant> {
    try {
      const configuration = await this.#configuration();
      return grant(await client.refreshTokenGrant(configuration, tokens.refresh), tokens);
    } catch (error) {
      if (error instanceof client.ResponseBodyError && error.error === "invalid_grant")
        throw new SessionEnded();
      throw error;
    }
  }

  async signOutUrl(idToken: string) {
    return client.buildEndSessionUrl(await this.#configuration(), {
      id_token_hint: idToken,
      post_logout_redirect_uri: new URL("/", this.config.appUrl).href,
    });
  }
}

function grant(response: client.TokenEndpointResponse, previous?: Tokens): Grant {
  const refresh = response.refresh_token ?? previous?.refresh;
  const id = response.id_token ?? previous?.id;
  if (!refresh || !id) throw new Error("Keycloak did not send every token");
  const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000);
  return {
    tokens: { access: response.access_token, refresh, id },
    accessExpiresAt: inSeconds(response.expires_in ?? 60),
    expiresAt: inSeconds(Number(response.refresh_expires_in) || 1800),
  };
}
