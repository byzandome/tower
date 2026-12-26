import { inject } from "@needle-di/core";
import type { Env } from "../config/env.ts";
import { ENV } from "../di.ts";

const TIMEOUT_MS = 5000;

/** Administers the accounts of Tower's realm. Only erasure needs it (ADR 0018). */
export class KeycloakAccounts {
  constructor(private readonly env: Env = inject(ENV)) {}

  /** Deletes the account and its sessions. One that is already gone counts as deleted, so it can be retried. */
  async delete(subject: string) {
    const { oidcIssuer, keycloakAdmin } = this.env;
    if (!keycloakAdmin)
      throw new Error("KEYCLOAK_ADMIN_CLIENT_ID is required to delete a Keycloak account");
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

    const users = `${oidcIssuer.replace("/realms/", "/admin/realms/")}/users`;
    const deleted = await fetch(`${users}/${encodeURIComponent(subject)}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!deleted.ok && deleted.status !== 404)
      throw new Error(`Keycloak did not delete the account: ${deleted.status}`);
  }
}
