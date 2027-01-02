import { createHmac } from "node:crypto";
import type { Config } from "./config.ts";
import {
  cookieName,
  failure,
  fromOurPages,
  passOn,
  readCookie,
  redirect,
  safeReturnTo,
  setCookie,
} from "./http.ts";
import { logFailure } from "./log.ts";
import { Oidc } from "./oidc.ts";
import { Sessions } from "./sessions.ts";

const LOGIN_SECONDS = 600;
/** The longest a browser keeps a cookie. The session itself ends when Keycloak says (ADR 0030). */
const SESSION_COOKIE_SECONDS = 400 * 24 * 60 * 60;
/** What a page may ask Keycloak to do to the account (ADR 0027); it confirms each with the Person. */
const ACCOUNT_ACTIONS =
  /^(UPDATE_PASSWORD|CONFIGURE_TOTP|webauthn-register-passwordless|delete_credential:[\w-]{1,64})$/;
/** What the API may learn from the browser. Cookies and `Authorization` never pass. */
const REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "content-type",
  "if-none-match",
  "last-event-id",
  "user-agent",
];
/** The largest body passed on to the API: the files people upload. */
const BODY_LIMIT = 10 * 1024 * 1024;

/** The only part of the web that sees both the browser and the tokens (ADR 0030). */
export class Gateway {
  readonly #oidc: Oidc;
  readonly #sessions: Sessions;

  constructor(readonly config: Config) {
    this.#oidc = new Oidc(config);
    this.#sessions = new Sessions(config.databaseUrl, (tokens) => this.#oidc.refresh(tokens));
  }

  close() {
    return this.#sessions.close();
  }

  /** `GET /auth/login?returnTo=/path`, with `action` to also change something of the account. */
  async login(request: Request) {
    const { searchParams } = new URL(request.url);
    const returnTo = safeReturnTo(this.config, searchParams.get("returnTo"));
    const action = searchParams.get("action") ?? undefined;
    if (action && !ACCOUNT_ACTIONS.test(action)) return failure(400, "Unknown action");
    let started;
    try {
      started = await this.#oidc.begin(action);
    } catch (error) {
      logFailure("Keycloak not available", error);
      return failure(503, "Sign-in is not available. Try again later.");
    }
    const { url, ...login } = started;
    const value = Buffer.from(JSON.stringify({ ...login, returnTo, action })).toString("base64url");
    return redirect(url, [setCookie(this.config, "login", value, LOGIN_SECONDS)]);
  }

  /** `GET /auth/callback`, where Keycloak sends the browser back. */
  async callback(request: Request) {
    const login = this.#pendingLogin(request);
    const { search, searchParams } = new URL(request.url);
    const forget = setCookie(this.config, "login", "", 0);
    // Another tab signed in, the page was reloaded or it took too long. The home page tells which:
    // starting again from here could go round for ever in a browser that keeps no cookies.
    if (!login || login.state !== searchParams.get("state")) return redirect("/");
    let grant;
    try {
      grant = await this.#oidc.finish(search, login);
    } catch (error) {
      logFailure("sign-in failed", error);
      return redirect("/?sign_in=failed", [forget]);
    }
    // Always a new id, so nobody can plant one before the sign-in.
    const id = await this.#sessions.create(grant);
    let returnTo = safeReturnTo(this.config, login.returnTo);
    if (login.action) {
      // Coming back from an action replaces the session; Keycloak's is still the same one.
      const previous = readCookie(request, cookieName(this.config, "session"));
      if (previous) await this.#sessions.end(previous).catch(() => {});
      const back = new URL(returnTo, this.config.appUrl);
      back.searchParams.set("account_action", searchParams.get("kc_action_status") ?? "error");
      returnTo = back.pathname + back.search + back.hash;
    }
    return redirect(returnTo, [
      setCookie(this.config, "session", id, SESSION_COOKIE_SECONDS),
      forget,
    ]);
  }

  /** `POST /auth/logout`, from a form. Ends the session here and in Keycloak. */
  async logout(request: Request) {
    if (!fromOurPages(this.config, request)) return failure(403, "Forbidden");
    const id = readCookie(request, cookieName(this.config, "session"));
    const idToken = id && (await this.#sessions.end(id));
    // With Keycloak down, the session here is over all the same.
    const location = idToken ? await this.#oidc.signOutUrl(idToken).catch(() => "/") : "/";
    return redirect(location, [setCookie(this.config, "session", "", 0)]);
  }

  /** `/api/*`: the same request to the API, with the access token of the session. */
  async api(request: Request) {
    if (!fromOurPages(this.config, request)) return failure(403, "Forbidden");
    if (Number(request.headers.get("content-length")) > BODY_LIMIT) return tooLarge();
    // The first one is the visitor: set by the trusted proxy, or replaced on the way in.
    const address = request.headers.get("x-forwarded-for")?.split(",")[0]!.trim() ?? "";
    const headers = new Headers();
    for (const name of REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set("x-forwarded-for", address);
    const secret = this.config.clientAddressSecret;
    if (secret) {
      const signature = createHmac("sha256", secret).update(address).digest("base64url");
      headers.set("x-tower-client", `${address};${signature}`);
    }

    const id = readCookie(request, cookieName(this.config, "session"));
    let access: string | undefined;
    try {
      access = id ? await this.#sessions.accessToken(id) : undefined;
    } catch (error) {
      logFailure("session not available", error);
      return failure(503, "Sign-in is not available. Try again later.");
    }
    if (access) headers.set("authorization", `Bearer ${access}`);

    const { pathname, search } = new URL(request.url);
    const body = request.body && limited(request.body, BODY_LIMIT);
    let response: Response;
    try {
      response = await fetch(this.config.apiUrl + pathname.slice("/api".length) + search, {
        method: request.method,
        headers,
        body: body?.stream,
        // Needed to send a body as it arrives.
        duplex: "half",
        redirect: "manual",
        cache: "no-store",
        // Closing the page also closes a live stream in the API.
        signal: request.signal,
      } as RequestInit);
    } catch (error) {
      if (body?.exceeded()) return tooLarge();
      if (!request.signal.aborted) logFailure("API not available", error);
      return failure(502, "Tower is not available. Try again later.");
    }

    // `fetch` already undid the encoding.
    const answer = passOn(response.headers, ["content-encoding", "content-length", "set-cookie"]);
    if (!answer.has("cache-control")) answer.set("cache-control", "no-store");
    // Next.js would compress a live stream, and hold it back until there is enough to send.
    if (answer.get("content-type")?.startsWith("text/event-stream"))
      answer.set("cache-control", `${answer.get("cache-control")}, no-transform`);
    if (id && !access) answer.append("set-cookie", setCookie(this.config, "session", "", 0));
    return new Response(response.body, { status: response.status, headers: answer });
  }

  #pendingLogin(request: Request) {
    const value = readCookie(request, cookieName(this.config, "login"));
    if (!value) return undefined;
    try {
      return JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as {
        verifier: string;
        state: string;
        nonce: string;
        returnTo: string;
        action?: string;
      };
    } catch {
      return undefined;
    }
  }
}

const tooLarge = () => failure(413, "The file is too large.");

/** The same bytes, until there are more than `limit`. */
function limited(source: ReadableStream<Uint8Array>, limit: number) {
  let size = 0;
  const stream = source.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > limit) controller.error(new Error("body too large"));
        else controller.enqueue(chunk);
      },
    }),
  );
  return { stream, exceeded: () => size > limit };
}
