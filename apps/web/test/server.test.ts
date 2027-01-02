import { createHmac } from "node:crypto";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config.ts";
import { Gateway } from "../src/server/gateway.ts";
import { safeReturnTo, withSecurityHeaders } from "../src/server/http.ts";
import { replaceForwardedFor } from "../src/server/visitor-address.ts";
import { startIssuer } from "./support.ts";

const APP = "https://tower.example.com";
let postgres: StartedPostgreSqlContainer;
let issuer: Awaited<ReturnType<typeof startIssuer>>;
let api: Bun.Server<undefined>;
let gateway: Gateway;
let second: Gateway;
let config: ReturnType<typeof loadConfig>;
let received: Request[] = [];
let streamClosed: ReturnType<typeof Promise.withResolvers<void>>;

beforeAll(async () => {
  [postgres, issuer] = await Promise.all([
    new PostgreSqlContainer("postgres:18").start(),
    startIssuer(`${APP}/auth/callback`),
  ]);
  api = Bun.serve({
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/stream") {
        streamClosed = Promise.withResolvers();
        return new Response(
          new ReadableStream({
            start: (controller) => controller.enqueue(new TextEncoder().encode("data: 1\n\n")),
            cancel: () => streamClosed.resolve(),
          }),
          { headers: { "content-type": "text/event-stream" } },
        );
      }
      if (pathname === "/file")
        return new Response(await request.bytes(), {
          headers: {
            "content-type": request.headers.get("content-type")!,
            "content-disposition": "attachment",
          },
        });
      const body = await request.text();
      received.push(new Request(request.url, { headers: new Headers(request.headers) }));
      return Response.json(
        { path: request.url.slice(api.url.origin.length), body },
        { status: 201, headers: { "set-cookie": "api=1", "x-kept": "yes" } },
      );
    },
  });
  config = loadConfig({
    APP_URL: APP,
    API_URL: `${api.url.origin}/`,
    DATABASE_URL: postgres.getConnectionUri(),
    OIDC_ISSUER: issuer.url,
    SHELL_CLIENT_SECRET: "shell-secret",
    TRUST_PROXY: "true",
    CLIENT_ADDRESS_SECRET: "a-secret-of-at-least-32-characters",
  });
  gateway = new Gateway(config);
  second = new Gateway(config);
}, 60_000);

beforeEach(() => {
  received = [];
  Object.assign(issuer.state, { accessSeconds: 300, renewals: 0, down: false });
});

afterAll(async () => {
  await Promise.all([gateway?.close(), second?.close()]);
  await Promise.all([api?.stop(true), issuer?.stop(), postgres?.stop()]);
});

const cookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0]!)
    .join("; ");

async function startLogin(returnTo = "/bookings?day=1") {
  const response = await gateway.login(
    new Request(`${APP}/auth/login?returnTo=${encodeURIComponent(returnTo)}`),
  );
  return { response, location: response.headers.get("location")!, cookie: cookies(response) };
}

async function signIn() {
  const login = await startLogin();
  const response = await gateway.callback(
    new Request(`${APP}/auth/callback${issuer.approve(login.location)}`, {
      headers: { cookie: login.cookie },
    }),
  );
  return { response, cookie: cookies(response) };
}

const get = (cookie: string, path = "/api/me", from = gateway) =>
  from.api(new Request(APP + path, { headers: { cookie, "x-forwarded-for": "203.0.113.7" } }));

describe("signing in", () => {
  it("returns to the page the person asked for, with a cookie scripts cannot read", async () => {
    const { response } = await signIn();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/bookings?day=1");
    const session = response.headers.getSetCookie().find((c) => c.includes("tower_session"))!;
    expect(session).toMatch(
      /^__Host-tower_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Secure; Max-Age=34560000$/,
    );
  });

  it("sends an account action to Keycloak and says how it went", async () => {
    const first = await signIn();
    const login = await gateway.login(
      new Request(`${APP}/auth/login?returnTo=%2Faccount&action=UPDATE_PASSWORD`),
    );
    const location = login.headers.get("location")!;
    expect(new URL(location).searchParams.get("kc_action")).toBe("UPDATE_PASSWORD");
    const back = await gateway.callback(
      new Request(`${APP}/auth/callback${issuer.approve(location)}&kc_action_status=success`, {
        headers: { cookie: `${cookies(login)}; ${first.cookie}` },
      }),
    );
    expect(back.headers.get("location")).toBe("/account?account_action=success");
    // The session before the action is gone.
    expect((await get(first.cookie)).headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("refuses an action it does not know", async () => {
    const response = await gateway.login(new Request(`${APP}/auth/login?action=delete_account`));
    expect(response.status).toBe(400);
  });

  it("refuses an answer that belongs to another sign-in", async () => {
    const [mine, theirs] = [await startLogin(), await startLogin()];
    const response = await gateway.callback(
      new Request(`${APP}/auth/callback${issuer.approve(theirs.location)}`, {
        headers: { cookie: mine.cookie },
      }),
    );
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("tells the home page when Keycloak refuses", async () => {
    const login = await startLogin();
    const state = new URL(login.location).searchParams.get("state")!;
    const response = await gateway.callback(
      new Request(`${APP}/auth/callback?error=access_denied&state=${state}`, {
        headers: { cookie: login.cookie },
      }),
    );
    expect(response.headers.get("location")).toBe("/?sign_in=failed");
    expect(cookies(response)).not.toContain("tower_session");
  });

  it.each([
    ["/admin", "/admin"],
    ["/a?b=c#d", "/a?b=c"],
    ["https://evil.example", "/"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    ["/\t/evil.example", "/"],
    ["/auth/logout", "/"],
    ["/x/../api/me", "/"],
    [null, "/"],
  ])("returnTo %j goes to %s", (value, expected) => {
    expect(safeReturnTo(config, value)).toBe(expected);
  });
});

describe("/api", () => {
  it("adds the token and keeps cookies and foreign credentials out", async () => {
    const { cookie } = await signIn();
    const response = await gateway.api(
      new Request(`${APP}/api/invitations/accept?x=1`, {
        method: "POST",
        headers: {
          cookie,
          origin: APP,
          authorization: "Bearer mine",
          "content-type": "application/json",
          // As a trusted proxy leaves it: the visitor first.
          "x-forwarded-for": "203.0.113.7, 10.0.0.1",
          "x-tower-client": "198.51.100.1;forged",
        },
        body: '{"token":"t"}',
      }),
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      path: "/invitations/accept?x=1",
      body: '{"token":"t"}',
    });
    expect(response.headers.get("x-kept")).toBe("yes");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.getSetCookie()).toEqual([]);
    const { headers } = received[0]!;
    expect(headers.get("authorization")).toMatch(/^Bearer access-/);
    expect(headers.get("cookie")).toBeNull();
    expect(headers.get("x-forwarded-for")).toBe("203.0.113.7");
    const signature = createHmac("sha256", config.clientAddressSecret!)
      .update("203.0.113.7")
      .digest("base64url");
    expect(headers.get("x-tower-client")).toBe(`203.0.113.7;${signature}`);
  });

  it.each([undefined, "null", "https://evil.example", "https://sub.tower.example.com"])(
    "refuses a change that comes from %s",
    async (origin) => {
      const { cookie } = await signIn();
      const headers = new Headers({ cookie });
      if (origin) headers.set("origin", origin);
      const request = () => new Request(`${APP}/api/me`, { method: "DELETE", headers });
      expect((await gateway.api(request())).status).toBe(403);
      expect(received).toEqual([]);
      const logout = new Request(`${APP}/auth/logout`, { method: "POST", headers });
      expect((await gateway.logout(logout)).status).toBe(403);
      expect((await get(cookie)).status).toBe(201);
    },
  );

  it("passes requests without a session, and forgets an unknown one", async () => {
    await gateway.api(new Request(`${APP}/api/health`));
    const response = await get("__Host-tower_session=unknown");
    expect(received.map((r) => r.headers.get("authorization"))).toEqual([null, null]);
    expect(response.headers.getSetCookie()[0]).toMatch(/^__Host-tower_session=;.*Max-Age=0$/);
  });

  it("carries files both ways without touching them", async () => {
    const { cookie } = await signIn();
    const file = crypto.getRandomValues(new Uint8Array(60_000));
    const response = await gateway.api(
      new Request(`${APP}/api/file`, {
        method: "PUT",
        headers: { cookie, origin: APP, "content-type": "application/pdf" },
        body: file,
      }),
    );
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe("attachment");
    expect(await response.bytes()).toEqual(file);
  });

  it.each([
    ["says its length", (bytes: Uint8Array<ArrayBuffer>): BodyInit => bytes],
    ["does not", (bytes: Uint8Array<ArrayBuffer>): BodyInit => new Blob([bytes]).stream()],
  ])("refuses more than 10 MB when the browser %s", async (_, body) => {
    const file = new Uint8Array(10 * 1024 * 1024 + 1);
    const headers = new Headers({ origin: APP });
    const sent = body(file);
    if (sent === file) headers.set("content-length", String(file.byteLength));
    const response = await gateway.api(
      new Request(`${APP}/api/file`, { method: "PUT", headers, body: sent }),
    );
    expect(response.status).toBe(413);
  });

  it("delivers a live stream as it comes and closes it with the page", async () => {
    const { cookie } = await signIn();
    const page = new AbortController();
    const response = await gateway.api(
      new Request(`${APP}/api/stream`, { headers: { cookie }, signal: page.signal }),
    );
    expect(response.headers.get("cache-control")).toBe("no-store, no-transform");
    const { value } = await response.body!.getReader().read();
    expect(new TextDecoder().decode(value)).toBe("data: 1\n\n");
    page.abort();
    await streamClosed.promise;
  });
});

describe("renewing", () => {
  it("uses the refresh token once for many requests, on two instances", async () => {
    issuer.state.accessSeconds = 10;
    const { cookie } = await signIn();
    issuer.state.accessSeconds = 300;
    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, i) => get(cookie, "/api/me", i % 2 ? gateway : second)),
    );
    expect(answers.map((r) => r.status)).toEqual(Array(12).fill(201));
    expect(issuer.state.renewals).toBe(1);
    expect(new Set(received.map((r) => r.headers.get("authorization"))).size).toBe(1);
  });

  it("ends the session when Keycloak did, and keeps it when Keycloak is only down", async () => {
    issuer.state.accessSeconds = 10;
    const { cookie } = await signIn();
    issuer.state.down = true;
    expect((await get(cookie)).status).toBe(503);
    issuer.state.down = false;
    expect((await get(cookie)).status).toBe(201);
    issuer.signOutEverywhere();
    const response = await get(cookie);
    expect(received.at(-1)!.headers.get("authorization")).toBeNull();
    expect(response.headers.getSetCookie()[0]).toContain("Max-Age=0");
  });
});

it("signs out here and in Keycloak", async () => {
  const { cookie } = await signIn();
  const response = await gateway.logout(
    new Request(`${APP}/auth/logout`, { method: "POST", headers: { cookie, origin: APP } }),
  );
  const location = new URL(response.headers.get("location")!);
  expect(location.pathname).toBe("/realms/tower/logout");
  expect(location.searchParams.get("post_logout_redirect_uri")).toBe(`${APP}/`);
  expect(location.searchParams.get("id_token_hint")).toBeTruthy();
  await get(cookie);
  expect(received[0]!.headers.get("authorization")).toBeNull();
});

it("stores neither the cookie nor the tokens in a readable form", async () => {
  const { cookie } = await signIn();
  const id = /tower_session=([\w-]+)/.exec(cookie)![1]!;
  const client = new Client({ connectionString: postgres.getConnectionUri() });
  await client.connect();
  const { rows } = await client.query("SELECT id_hash, tokens FROM shell.sessions");
  await client.end();
  const stored = rows.map((r) => Buffer.concat([r.id_hash, r.tokens]).toString("latin1")).join();
  expect(rows.length).toBeGreaterThan(0);
  expect(stored).not.toContain(id);
  expect(stored).not.toContain("access-");
});

it("replaces the address a visitor claims with the one of the connection", () => {
  const headers = { "x-forwarded-for": "198.51.100.1" };
  replaceForwardedFor({ headers, socket: { remoteAddress: "203.0.113.7" } as never });
  expect(headers["x-forwarded-for"]).toBe("203.0.113.7");
});

it("sends every answer with the security headers", () => {
  const { headers } = withSecurityHeaders(config, new Response());
  expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(headers.get("content-security-policy")).toContain(new URL(issuer.url).origin);
  expect(headers.get("strict-transport-security")).toBeTruthy();
});
