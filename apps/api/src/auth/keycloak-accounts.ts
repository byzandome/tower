import { inject } from "@needle-di/core";
import type { Env } from "../config/env.ts";
import { ENV } from "../di.ts";

const TIMEOUT_MS = 5000;

/** What an account signs in with. Never the secret itself. */
export interface Credential {
  id: string;
  /** `password`, `otp`, `webauthn` (second factor) or `webauthn-passwordless` (passkey). */
  type: string;
  userLabel?: string;
  createdDate?: number;
}

export interface SignedInSession {
  id: string;
  ipAddress?: string;
  /** Milliseconds since 1970, as `lastAccess`. */
  start: number;
  lastAccess: number;
  /** The clients signed in through it, by id, with their `client_id`. */
  clients?: Record<string, string>;
}

/**
 * Administers the accounts of Tower's realm (ADR 0018): erasure, and what a Person sees about
 * their own sign-in (ADR 0027). Changing a password or a passkey happens in Keycloak's pages.
 */
export class KeycloakAccounts {
  constructor(private readonly env: Env = inject(ENV)) {}

  private async admin(method: "GET" | "DELETE", path: string) {
    const { oidcIssuer, keycloakAdmin } = this.env;
    if (!keycloakAdmin)
      throw new Error("KEYCLOAK_ADMIN_CLIENT_ID is required to administer Keycloak accounts");
    const granted = await fetch(`${oidcIssuer}/protocol/openid-connect/token`, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: keycloakAdmin.clientId,
        client_secret: keycloakAdmin.clientSecret,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!granted.ok) throw new Error(`Keycloak refused the admin client: ${granted.status}`);
    const { access_token: token } = (await granted.json()) as { access_token: string };

    return fetch(`${oidcIssuer.replace("/realms/", "/admin/realms/")}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  private async read<Data>(path: string): Promise<Data> {
    const response = await this.admin("GET", path);
    if (!response.ok) throw new Error(`Keycloak did not answer: ${response.status}`);
    return (await response.json()) as Data;
  }

  /** What is already gone counts as deleted, so it can be retried. */
  private async remove(path: string) {
    const deleted = await this.admin("DELETE", path);
    if (!deleted.ok && deleted.status !== 404)
      throw new Error(`Keycloak did not delete: ${deleted.status}`);
  }

  /** Deletes the account and its sessions. */
  delete(subject: string) {
    return this.remove(`/users/${encodeURIComponent(subject)}`);
  }

  credentials(subject: string) {
    return this.read<Credential[]>(`/users/${encodeURIComponent(subject)}/credentials`);
  }

  sessions(subject: string) {
    return this.read<SignedInSession[]>(`/users/${encodeURIComponent(subject)}/sessions`);
  }

  /** Takes any session of the realm: check whose it is first. */
  endSession(sessionId: string) {
    return this.remove(`/sessions/${encodeURIComponent(sessionId)}`);
  }
}
