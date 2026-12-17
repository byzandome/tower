import { expect } from "vitest";
import { InvitationsService } from "../src/access/invitations.service.ts";
import { OrganizationsService } from "../src/access/organizations.service.ts";
import type { TestApp } from "./support.ts";

export const PASSWORD = "a long enough password";
const headers = { "content-type": "application/json", origin: "http://localhost:3001" };

export interface TestOrganization {
  id: string;
  adminRoleId: string;
}

/** Small client over the in-process app: JSON requests with an optional session cookie. */
export function createClient(t: TestApp) {
  const call = (
    method: "POST" | "PUT" | "GET" | "DELETE",
    url: string,
    body?: unknown,
    cookie?: string,
  ) =>
    t.app.inject({
      method,
      url,
      payload: body === undefined ? undefined : JSON.stringify(body),
      headers: cookie ? { ...headers, cookie } : headers,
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

  async function signIn(email: string) {
    const res = await call("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
    expect(res.statusCode).toBe(200);
    return res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  }

  /** Invitation by the platform, accepted by the invited Person, then a session for them. */
  async function onboard(org: TestOrganization, email: string, roleId = org.adminRoleId) {
    await t.app
      .get(InvitationsService)
      .invite({ organizationId: org.id, email, roleId, invitedBy: null });
    const res = await call("POST", "/invitations/accept", {
      token: tokenFor(email),
      name: "Person",
      password: PASSWORD,
    });
    expect(res.statusCode).toBe(201);
    return { personId: (res.json() as { personId: string }).personId, cookie: await signIn(email) };
  }

  return {
    get: (url: string, cookie?: string) => call("GET", url, undefined, cookie),
    post: (url: string, body: unknown, cookie?: string) => call("POST", url, body, cookie),
    put: (url: string, body: unknown, cookie?: string) => call("PUT", url, body, cookie),
    del: (url: string, cookie?: string) => call("DELETE", url, undefined, cookie),
    tokenFor,
    newOrganization,
    signIn,
    onboard,
  };
}
