import { Container } from "@needle-di/core";
import { securityRoutes } from "./account/security.routes.ts";
import { SecurityService } from "./account/security.service.ts";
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
import { AccessTokens } from "./auth/access-tokens.ts";
import { KeycloakAccounts } from "./auth/keycloak-accounts.ts";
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
import { createDb } from "./db/client.ts";
import { ACCESS_TOKENS, DB, ENV, MAILER, PUSH_PROVIDER } from "./di.ts";
import { healthRoutes } from "./health/health.routes.ts";
import { buildOpenApiDocument } from "./http/openapi.ts";
import { createFetch, type Route } from "./http/router.ts";
import { JobsService } from "./jobs/jobs.service.ts";
import { expensesRoutes } from "./leasing/expenses.routes.ts";
import { ExpensesService } from "./leasing/expenses.service.ts";
import { LeasesService } from "./leasing/leases.service.ts";
import { leasingRoutes } from "./leasing/leasing.routes.ts";
import { UnitsService } from "./leasing/units.service.ts";
import { createMailer, type Mailer } from "./mail/mailer.ts";
import { Messages } from "./messages/messages.ts";
import { metersRoutes } from "./metering/meters.routes.ts";
import { MetersService } from "./metering/meters.service.ts";
import { notificationsRoutes } from "./notifications/notifications.routes.ts";
import { NotificationsService } from "./notifications/notifications.service.ts";
import { LoggingPushProvider, type PushProvider } from "./notifications/push-provider.ts";
import { RemindersService } from "./notifications/reminders.service.ts";
import { RequestNotifier } from "./notifications/request-notifier.ts";
import { meRoutes } from "./people/me.routes.ts";
import { PeopleService } from "./people/people.service.ts";
import { portfolioRoutes } from "./portfolio/portfolio.routes.ts";
import { PortfolioService } from "./portfolio/portfolio.service.ts";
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
 * The composition root: it registers what the container cannot build by itself (the database,
 * the environment, the adapters) and every service; services take what they need with `inject`.
 */
export function createApp({ env, mailer }: AppOptions): App {
  const { db, close: closeDb } = createDb(env.databaseUrl);
  const container = new Container();
  container.bind({ provide: DB, useValue: db });
  container.bind({ provide: ENV, useValue: env });
  container.bind({ provide: MAILER, useValue: mailer ?? createMailer(env) });
  container.bind({ provide: PUSH_PROVIDER, useValue: new LoggingPushProvider() });
  container.bind({
    provide: ACCESS_TOKENS,
    useValue: new AccessTokens({
      issuer: env.oidcIssuer,
      audience: env.oidcAudience,
      jwksUri: env.oidcJwksUri,
    }),
  });
  const services: (new () => unknown)[] = [
    AuditService,
    RateLimiter,
    RequestEvents,
    Messages,
    KeycloakAccounts,
    InvitationsService,
    AccessRequestsService,
    RolesService,
    OrganizationsService,
    BaseRolesSync,
    BuildingsService,
    ClientAccountsService,
    UnitsService,
    LeasesService,
    ExpensesService,
    MetersService,
    PortfolioService,
    CatalogService,
    BookingService,
    RequestsService,
    NotificationsService,
    RemindersService,
    RequestNotifier,
    NewsService,
    PrivacyService,
    DataSubjectRequestsService,
    RetentionService,
    ReportsService,
    PeopleService,
    SecurityService,
    JobsService,
  ];
  for (const service of services) container.bind(service);
  const get = <T>(service: Constructor<T>): T => container.get(service);

  const resolvedMailer = container.get(MAILER);
  const push = container.get(PUSH_PROVIDER);
  const tokens = container.get(ACCESS_TOKENS);
  const limiter = get(RateLimiter);
  const events = get(RequestEvents);
  const baseRoles = get(BaseRolesSync);
  const notifier = get(RequestNotifier);
  const jobs = get(JobsService);
  const audit = get(AuditService);

  const routes: Route[] = [
    ...healthRoutes(),
    ...meRoutes(get(PeopleService)),
    ...securityRoutes(get(SecurityService)),
    ...rolesRoutes(get(RolesService)),
    ...invitationsRoutes(get(InvitationsService)),
    ...accessRequestsRoutes(get(AccessRequestsService)),
    ...organizationsRoutes(get(OrganizationsService)),
    ...auditRoutes(audit),
    ...buildingsRoutes(get(BuildingsService)),
    ...clientAccountsRoutes(get(ClientAccountsService)),
    ...leasingRoutes(get(UnitsService), get(LeasesService)),
    ...expensesRoutes(get(ExpensesService)),
    ...metersRoutes(get(MetersService)),
    ...portfolioRoutes(get(PortfolioService)),
    ...catalogRoutes(get(CatalogService)),
    ...bookingRoutes(get(BookingService)),
    ...requestsRoutes(get(RequestsService), events),
    ...notificationsRoutes(get(NotificationsService)),
    ...newsRoutes(get(NewsService)),
    ...privacyRoutes(get(PrivacyService)),
    ...dataSubjectRequestsRoutes(get(DataSubjectRequestsService)),
    ...retentionRoutes(get(RetentionService)),
    ...reportsRoutes(get(ReportsService)),
  ];
  const { trustProxy, clientAddressSecret } = env;
  const handle = createFetch(routes, { tokens, db, limiter, trustProxy, clientAddressSecret });
  let server: ReturnType<typeof Bun.serve> | undefined;

  return {
    mailer: resolvedMailer,
    push,
    fetch: handle,
    async inject({ method, url, headers, payload }) {
      const response = await handle(
        new Request(new URL(url, "http://localhost"), {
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
        json: () => JSON.parse(body) as unknown,
      };
    },
    get,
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
