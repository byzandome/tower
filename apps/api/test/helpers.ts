import { expect } from "vitest";
import { InvitationsService } from "../src/access/invitations.service.ts";
import { OrganizationsService } from "../src/access/organizations.service.ts";
import type { TestApp } from "./support.ts";

const headers = { "content-type": "application/json" };

export interface TestOrganization {
  id: string;
  adminRoleId: string;
}

/** Small client over the in-process app: JSON requests with an optional access token. */
export function createClient(t: TestApp) {
  const call = (
    method: "POST" | "PUT" | "PATCH" | "GET" | "DELETE",
    url: string,
    body?: unknown,
    accessToken?: string,
  ) =>
    t.app.inject({
      method,
      url,
      payload: body === undefined ? undefined : JSON.stringify(body),
      headers: accessToken ? { ...headers, authorization: `Bearer ${accessToken}` } : headers,
    });

  const tokenFor = (email: string) =>
    [...t.mails]
      .reverse()
      .find((m) => m.to === email && m.text.includes("token="))
      ?.text.match(/token=([\w-]+)/)?.[1] ?? "";

  async function newOrganization(slug: string): Promise<TestOrganization> {
    const { organization, roles } = await t.app
      .get(OrganizationsService)
      .create({ name: slug, slug });
    return { id: organization.id, adminRoleId: roles[0]!.id };
  }

  /** What Keycloak would give the account with this email. */
  const signIn = (email: string) => t.issuer.token({ email });

  /** Accepts the last Invitation sent to the email, signed in as its owner. */
  const accept = async (email: string, name?: string) =>
    call(
      "POST",
      "/invitations/accept",
      { token: tokenFor(email) },
      await t.issuer.token({ email, name }),
    );

  /** Invitation by the platform, accepted by the invited Person, then an access token for them. */
  async function onboard(org: TestOrganization, email: string, roleId = org.adminRoleId) {
    await t.app
      .get(InvitationsService)
      .invite({ organizationId: org.id, email, roleId, invitedBy: null });
    const res = await accept(email, "Person");
    expect(res.statusCode).toBe(201);
    return {
      personId: (res.json() as { personId: string }).personId,
      accessToken: await signIn(email),
    };
  }

  return {
    get: (url: string, accessToken?: string) => call("GET", url, undefined, accessToken),
    post: (url: string, body: unknown, accessToken?: string) =>
      call("POST", url, body, accessToken),
    put: (url: string, body: unknown, accessToken?: string) => call("PUT", url, body, accessToken),
    patch: (url: string, body: unknown, accessToken?: string) =>
      call("PATCH", url, body, accessToken),
    del: (url: string, accessToken?: string) => call("DELETE", url, undefined, accessToken),
    tokenFor,
    newOrganization,
    signIn,
    accept,
    onboard,
  };
}
