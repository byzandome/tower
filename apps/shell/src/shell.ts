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
import { Oidc } from "./oidc.ts";
import { Sessions } from "./sessions.ts";

const LOGIN_SECONDS = 600;
/** The longest a browser keeps a cookie. The session itself ends when Keycloak says (ADR 0020). */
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

/** The only part of Tower that sees both the browser and the tokens (ADR 0020). */
export class Shell {
  readonly #oidc: Oidc;
  readonly #sessions: Sessions;

  constructor(private readonly config: Config) {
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
      console.error(`Keycloak not available: ${String(error)}`);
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
      console.error(`sign-in failed: ${String(error)}`);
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
  async api(request: Request, address: string) {
    if (!fromOurPages(this.config, request)) return failure(403, "Forbidden");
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
      console.error(`session not available: ${String(error)}`);
      return failure(503, "Sign-in is not available. Try again later.");
    }
    if (access) headers.set("authorization", `Bearer ${access}`);

    const { pathname, search } = new URL(request.url);
    let response: Response;
    try {
      response = await fetch(this.config.apiUrl + pathname.slice("/api".length) + search, {
        method: request.method,
        headers,
        body: request.body,
        redirect: "manual",
        // Closing the page also closes a live stream in the API.
        signal: request.signal,
      });
    } catch (error) {
      if (!request.signal.aborted) console.error(`API not available: ${String(error)}`);
      return failure(502, "Tower is not available. Try again later.");
    }

    // `fetch` already undid the encoding.
    const answer = passOn(response.headers, ["content-encoding", "content-length", "set-cookie"]);
    if (!answer.has("cache-control")) answer.set("cache-control", "no-store");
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
