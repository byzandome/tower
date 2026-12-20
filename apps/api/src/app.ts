import { accessRequestsRoutes } from "./access/access-requests.routes.ts";
import { AccessRequestsService } from "./access/access-requests.service.ts";
import { BaseRolesSync } from "./access/base-roles-sync.ts";
import { invitationsRoutes } from "./access/invitations.routes.ts";
import { InvitationsService } from "./access/invitations.service.ts";
import { organizationsRoutes } from "./access/organizations.routes.ts";
import { OrganizationsService } from "./access/organizations.service.ts";
import { rolesRoutes } from "./access/roles.routes.ts";
import { RolesService } from "./access/roles.service.ts";
import { auditRoutes } from "./audit/audit.routes.ts";
import { AuditService } from "./audit/audit.service.ts";
import { createAuth } from "./auth/auth.ts";
import { bookingRoutes } from "./booking/booking.routes.ts";
import { BookingService } from "./booking/booking.service.ts";
import { catalogRoutes } from "./catalog/catalog.routes.ts";
import { CatalogService } from "./catalog/catalog.service.ts";
import { dataSubjectRequestsRoutes } from "./compliance/data-subject-requests.routes.ts";
import { DataSubjectRequestsService } from "./compliance/data-subject-requests.service.ts";
import { privacyRoutes } from "./compliance/privacy.routes.ts";
import { PrivacyService } from "./compliance/privacy.service.ts";
import { retentionRoutes } from "./compliance/retention.routes.ts";
import { RetentionService } from "./compliance/retention.service.ts";
import type { Env } from "./config/env.ts";
import { newsRoutes } from "./content/news.routes.ts";
import { NewsService } from "./content/news.service.ts";
import { creditsRoutes } from "./credits/credits.routes.ts";
import { CreditsService } from "./credits/credits.service.ts";
import { createDb } from "./db/client.ts";
import { healthRoutes } from "./health/health.routes.ts";
import { buildOpenApiDocument } from "./http/openapi.ts";
import { createFetch, type Route } from "./http/router.ts";
import { JobsService } from "./jobs/jobs.service.ts";
import { createMailer, type Mailer } from "./mail/mailer.ts";
import { Messages } from "./messages/messages.ts";
import { notificationsRoutes } from "./notifications/notifications.routes.ts";
import { NotificationsService } from "./notifications/notifications.service.ts";
import { LoggingPushProvider, type PushProvider } from "./notifications/push-provider.ts";
import { RemindersService } from "./notifications/reminders.service.ts";
import { RequestNotifier } from "./notifications/request-notifier.ts";
import { meRoutes } from "./people/me.routes.ts";
import { PeopleService } from "./people/people.service.ts";
import { RateLimiter } from "./rate-limit/rate-limiter.ts";
import { reportsRoutes } from "./reports/reports.routes.ts";
import { ReportsService } from "./reports/reports.service.ts";
import { RequestEvents } from "./requests/request-events.ts";
import { requestsRoutes } from "./requests/requests.routes.ts";
import { RequestsService } from "./requests/requests.service.ts";
import { buildingsRoutes } from "./structure/buildings.routes.ts";
import { BuildingsService } from "./structure/buildings.service.ts";
import { clientAccountsRoutes } from "./structure/client-accounts.routes.ts";
import { ClientAccountsService } from "./structure/client-accounts.service.ts";

export interface AppOptions {
  env: Env;
  /** Defaults to SMTP; tests inject a recorder. */
  mailer?: Mailer;
}

export interface InjectOptions {
  method: string;
  url: string;
  headers?: Record<string, string>;
  payload?: string;
}

export interface InjectResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  cookies: { name: string; value: string }[];
  json(): unknown;
}

type Constructor<T> = abstract new (...args: never[]) => T;

export interface App {
  /** The adapters the app was built with, for tests that watch them. */
  readonly mailer: Mailer;
  readonly push: PushProvider;
  /** Serves one request in process; what the HTTP server calls for every request. */
  fetch(request: Request, ip?: string): Promise<Response>;
  /** A request made in process, without a socket: what tests use. */
  inject(options: InjectOptions): Promise<InjectResponse>;
  /** The one instance of a service. */
  get<T>(service: Constructor<T>): T;
  /** The OpenAPI document that `packages/contracts` turns into the client. */
  openApi(): ReturnType<typeof buildOpenApiDocument>;
  /** Starts what runs in the background: base role sync, notifier and periodic jobs. */
  init(): Promise<void>;
  /** Listens on `port`, after `init`. */
  listen(port: number, hostname?: string): ReturnType<typeof Bun.serve>;
  close(): Promise<void>;
}

/**
 * The composition root: every service is built here, once, from the ones it needs. There is no
 * container; reading this function is reading the dependency graph.
 */
export function createApp({ env, mailer }: AppOptions): App {
  const { db, close: closeDb } = createDb(env.databaseUrl);
  const push = new LoggingPushProvider();
  const resolvedMailer = mailer ?? createMailer(env);
  const messages = new Messages(db, resolvedMailer, push);
  const auth = createAuth({
    db,
    messages,
    baseURL: env.publicUrl,
    secret: env.authSecret,
    trustedOrigins: env.webOrigins,
    passkeyRpId: env.passkeyRpId,
  });

  const audit = new AuditService(db);
  const limiter = new RateLimiter(db);
  const events = new RequestEvents();
  const invitations = new InvitationsService(db, messages, env, audit);
  const accessRequests = new AccessRequestsService(db, audit, invitations);
  const roles = new RolesService(db, audit);
  const organizations = new OrganizationsService(db, audit);
  const baseRoles = new BaseRolesSync(db);
  const buildings = new BuildingsService(db, audit);
  const clientAccounts = new ClientAccountsService(db, audit, invitations);
  const catalog = new CatalogService(db, audit);
  const credits = new CreditsService(db, audit);
  const booking = new BookingService(db, env, audit, credits);
  const requests = new RequestsService(db, audit, credits, catalog, events);
  const notifications = new NotificationsService(db, messages);
  const reminders = new RemindersService(db, notifications);
  const notifier = new RequestNotifier(events, notifications);
  const news = new NewsService(db, audit, notifications);
  const privacy = new PrivacyService(db, audit);
  const dataSubjectRequests = new DataSubjectRequestsService(db, audit);
  const retention = new RetentionService(db, audit);
  const reports = new ReportsService(db);
  const people = new PeopleService(db, audit);
  const jobs = new JobsService(env, reminders, catalog, retention, limiter);

  const services = new Map<unknown, unknown>(
    [
      audit,
      limiter,
      events,
      invitations,
      accessRequests,
      roles,
      organizations,
      buildings,
      clientAccounts,
      catalog,
      credits,
      booking,
      requests,
      notifications,
      reminders,
      news,
      privacy,
      dataSubjectRequests,
      retention,
      reports,
      people,
      jobs,
      messages,
      baseRoles,
      notifier,
    ].map((service) => [service.constructor, service]),
  );

  const routes: Route[] = [
    ...healthRoutes(),
    ...meRoutes(people),
    ...rolesRoutes(roles),
    ...invitationsRoutes(invitations),
    ...accessRequestsRoutes(accessRequests),
    ...organizationsRoutes(organizations),
    ...auditRoutes(audit),
    ...buildingsRoutes(buildings),
    ...clientAccountsRoutes(clientAccounts),
    ...catalogRoutes(catalog),
    ...bookingRoutes(booking),
    ...creditsRoutes(credits),
    ...requestsRoutes(requests, events),
    ...notificationsRoutes(notifications),
    ...newsRoutes(news),
    ...privacyRoutes(privacy),
    ...dataSubjectRequestsRoutes(dataSubjectRequests),
    ...retentionRoutes(retention),
    ...reportsRoutes(reports),
  ];
  const handle = createFetch(routes, { auth, db, limiter, trustProxy: env.trustProxy });
  let server: ReturnType<typeof Bun.serve> | undefined;

  return {
    mailer: resolvedMailer,
    push,
    fetch: handle,
    async inject({ method, url, headers, payload }) {
      const response = await handle(
        new Request(new URL(url, env.publicUrl), {
          method,
          headers,
          ...(payload === undefined ? {} : { body: payload }),
        }),
      );
      const body = await response.text();
      return {
        statusCode: response.status,
        headers: Object.fromEntries(response.headers),
        body,
        cookies: response.headers.getSetCookie().map((cookie) => {
          const [pair = ""] = cookie.split(";");
          const at = pair.indexOf("=");
          return { name: pair.slice(0, at), value: pair.slice(at + 1) };
        }),
        json: () => JSON.parse(body) as unknown,
      };
    },
    get<T>(service: Constructor<T>) {
      const found = services.get(service);
      if (!found) throw new Error(`${service.name} is not a service of this app`);
      return found as T;
    },
    openApi: () => buildOpenApiDocument(routes),
    async init() {
      await baseRoles.onApplicationBootstrap();
      notifier.onModuleInit();
      jobs.onApplicationBootstrap();
    },
    listen(port, hostname = "0.0.0.0") {
      server = Bun.serve({
        port,
        hostname,
        // Server-sent events stay open on purpose.
        idleTimeout: 0,
        fetch: (request, bunServer) => handle(request, bunServer.requestIP(request)?.address),
      });
      return server;
    },
    async close() {
      await server?.stop();
      jobs.onModuleDestroy();
      notifier.onModuleDestroy();
      await closeDb();
    },
  };
}
