import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import { CatalogService } from "../catalog/catalog.service.ts";
import { assertCustomFields } from "../catalog/custom-fields.ts";
import { DB } from "../core/tokens.ts";
import { CreditsService } from "../credits/credits.service.ts";
import type { Database } from "../db/client.ts";
import {
  catalogItems,
  clientAccountBuildings,
  clientAccountMembers,
  fulfillmentTeamMembers,
  memberships,
  people,
  requestEvents,
  requestItems,
  requestStates,
  roles,
  serviceRequests,
  services,
} from "../db/schema/index.ts";
import { RequestEvents } from "./request-events.ts";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export const DEFAULT_STATES = ["Requested", "Accepted", "Delivered"];

export interface CreateRequestInput {
  serviceId: string;
  clientAccountId: string;
  items: { catalogItemId: string; quantity: number }[];
  note?: string;
  fields: Record<string, unknown>;
}

@Injectable()
export class RequestsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly credits: CreditsService,
    private readonly catalog: CatalogService,
    private readonly events: RequestEvents,
  ) {}

  // ---- States and teams -----------------------------------------------------------------

  async states(organizationId: string, serviceId: string) {
    await this.requestable(organizationId, serviceId);
    return this.db.transaction((tx) => this.ensureStates(tx, organizationId, serviceId));
  }

  /** The steps are named by position: renaming keeps the Requests where they are. */
  async setStates(organizationId: string, actorId: string, serviceId: string, names: string[]) {
    await this.requestable(organizationId, serviceId);
    const trimmed = names.map((n) => n.trim());
    if (trimmed.length < 2 || trimmed.length > 8 || trimmed.some((n) => !n))
      throw new BadRequestException("Give between 2 and 8 named states");
    if (new Set(trimmed.map((n) => n.toLowerCase())).size !== trimmed.length)
      throw new BadRequestException("State names must be different");
    return this.db.transaction(async (tx) => {
      const current = await this.ensureStates(tx, organizationId, serviceId);
      for (const [position, name] of trimmed.entries()) {
        const existing = current.find((s) => s.position === position);
        if (existing) {
          await tx.update(requestStates).set({ name }).where(eq(requestStates.id, existing.id));
        } else {
          await tx.insert(requestStates).values({ organizationId, serviceId, position, name });
        }
      }
      const dropped = current.filter((s) => s.position >= trimmed.length);
      if (dropped.length > 0) {
        const [used] = await tx
          .select({ id: serviceRequests.id })
          .from(serviceRequests)
          .where(
            and(
              inArray(
                serviceRequests.stateId,
                dropped.map((s) => s.id),
              ),
              eq(serviceRequests.status, "open"),
            ),
          )
          .limit(1);
        if (used) throw new ConflictException("Open requests are still in a state you remove");
        const [history] = await tx
          .select({ id: serviceRequests.id })
          .from(serviceRequests)
          .where(
            inArray(
              serviceRequests.stateId,
              dropped.map((s) => s.id),
            ),
          )
          .limit(1);
        if (history) throw new ConflictException("Delivered requests ended in a state you remove");
        await tx.delete(requestStates).where(
          inArray(
            requestStates.id,
            dropped.map((s) => s.id),
          ),
        );
      }
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "request_states.set",
        subject: { type: "service", id: serviceId },
        metadata: { count: trimmed.length },
      });
      return tx
        .select()
        .from(requestStates)
        .where(eq(requestStates.serviceId, serviceId))
        .orderBy(asc(requestStates.position));
    });
  }

  async team(organizationId: string, serviceId: string) {
    await this.requestable(organizationId, serviceId);
    return this.db
      .select({ personId: fulfillmentTeamMembers.personId, name: people.name })
      .from(fulfillmentTeamMembers)
      .innerJoin(people, eq(people.id, fulfillmentTeamMembers.personId))
      .where(eq(fulfillmentTeamMembers.serviceId, serviceId))
      .orderBy(asc(people.name));
  }

  /** Replaces the whole team. Only Staff of the Organization can be on it. */
  async setTeam(organizationId: string, actorId: string, serviceId: string, personIds: string[]) {
    await this.requestable(organizationId, serviceId);
    const unique = [...new Set(personIds)];
    if (unique.length > 0) {
      const staff = await this.db
        .select({ personId: memberships.personId })
        .from(memberships)
        .where(
          and(
            eq(memberships.organizationId, organizationId),
            inArray(memberships.personId, unique),
          ),
        );
      if (staff.length !== unique.length)
        throw new BadRequestException("Everyone on the team must be staff of the organization");
    }
    await this.db.transaction(async (tx) => {
      await tx
        .delete(fulfillmentTeamMembers)
        .where(eq(fulfillmentTeamMembers.serviceId, serviceId));
      if (unique.length > 0)
        await tx
          .insert(fulfillmentTeamMembers)
          .values(unique.map((personId) => ({ organizationId, serviceId, personId })));
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "fulfillment_team.set",
        subject: { type: "service", id: serviceId },
        metadata: { members: unique.length },
      });
    });
    return this.team(organizationId, serviceId);
  }

  // ---- Making and cancelling Requests ----------------------------------------------------

  async create(
    organizationId: string,
    personId: string,
    input: CreateRequestInput,
    now = new Date(),
  ) {
    const service = await this.requestable(organizationId, input.serviceId);
    if (!service.active) throw new BadRequestException("This service is not available");

    const [member] = await this.db
      .select({ id: clientAccountMembers.id })
      .from(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.organizationId, organizationId),
          eq(clientAccountMembers.clientAccountId, input.clientAccountId),
          eq(clientAccountMembers.personId, personId),
        ),
      );
    if (!member) throw new ForbiddenException("You are not a member of that account");
    const [serves] = await this.db
      .select({ id: clientAccountBuildings.buildingId })
      .from(clientAccountBuildings)
      .where(
        and(
          eq(clientAccountBuildings.clientAccountId, input.clientAccountId),
          eq(clientAccountBuildings.buildingId, service.buildingId),
        ),
      );
    if (!serves)
      throw new ForbiddenException("This account does not consume services in that building");

    if (new Set(input.items.map((i) => i.catalogItemId)).size !== input.items.length)
      throw new BadRequestException("List each item once and set its quantity");
    await assertCustomFields(this.db, service.id, input.fields);
    await this.catalog.resetDueStock(now, service.id);

    const created = await this.db.transaction(async (tx) => {
      const states = await this.ensureStates(tx, organizationId, service.id);
      const first = states[0]!;

      const lines: { item: typeof catalogItems.$inferSelect; quantity: number }[] = [];
      for (const wanted of input.items) {
        const [item] = await tx
          .select()
          .from(catalogItems)
          .where(
            and(
              eq(catalogItems.id, wanted.catalogItemId),
              eq(catalogItems.serviceId, service.id),
              eq(catalogItems.organizationId, organizationId),
            ),
          );
        if (!item || !item.active) throw new BadRequestException("An item is not available");
        // The conditional update takes the stock or fails, so two orders cannot take the last one.
        const [taken] = await tx
          .update(catalogItems)
          .set({ stockRemaining: sql`${catalogItems.stockRemaining} - ${wanted.quantity}` })
          .where(
            and(
              eq(catalogItems.id, item.id),
              sql`(${catalogItems.stockRemaining} is null or ${catalogItems.stockRemaining} >= ${wanted.quantity})`,
            ),
          )
          .returning({ id: catalogItems.id });
        if (!taken) throw new ConflictException(`Not enough ${item.name} left`);
        lines.push({ item, quantity: wanted.quantity });
      }
      const creditsCost = lines.reduce((sum, l) => sum + l.item.priceCredits * l.quantity, 0);

      const [request] = await tx
        .insert(serviceRequests)
        .values({
          organizationId,
          serviceId: service.id,
          clientAccountId: input.clientAccountId,
          personId,
          stateId: first.id,
          note: input.note ?? null,
          fields: input.fields,
          creditsCost,
        })
        .returning();
      if (lines.length > 0)
        await tx.insert(requestItems).values(
          lines.map((l) => ({
            organizationId,
            requestId: request!.id,
            catalogItemId: l.item.id,
            name: l.item.name,
            quantity: l.quantity,
            unitCredits: l.item.priceCredits,
          })),
        );
      await this.credits.charge(
        tx,
        {
          organizationId,
          clientAccountId: input.clientAccountId,
          personId,
          requestId: request!.id,
          amount: creditsCost,
        },
        now,
      );
      await tx.insert(requestEvents).values({
        organizationId,
        requestId: request!.id,
        stateId: first.id,
        status: "open",
        actorId: personId,
        occurredAt: now,
      });
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId },
        action: "request.created",
        subject: { type: "request", id: request!.id },
        metadata: { serviceId: service.id, creditsCost },
      });
      return { request: request!, state: first.name };
    });
    this.events.publish({
      type: "created",
      organizationId,
      serviceId: service.id,
      requestId: created.request.id,
      personId,
      state: created.state,
      status: "open",
    });
    return this.get(organizationId, created.request.id);
  }

  /** Cancels a Request nobody has started yet, gives the Credits back and returns the stock. */
  async cancel(organizationId: string, actorId: string, requestId: string, now = new Date()) {
    const request = await this.find(organizationId, requestId);
    const [owner] = await this.db
      .select({ id: clientAccountMembers.id })
      .from(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.clientAccountId, request.clientAccountId),
          eq(clientAccountMembers.personId, actorId),
          eq(clientAccountMembers.role, "owner"),
        ),
      );
    if (
      request.personId !== actorId &&
      !owner &&
      !(await this.hasPermission(organizationId, actorId, "requests.manage"))
    )
      throw new ForbiddenException();

    const states = await this.statesOf(request.serviceId);
    if (request.stateId !== states[0]!.id || request.status !== "open")
      throw new ConflictException("The request is already being prepared");

    const state = states[0]!.name;
    await this.db.transaction(async (tx) => {
      const [cancelled] = await tx
        .update(serviceRequests)
        .set({
          status: "cancelled",
          closedAt: now,
          updatedAt: now,
          creditsRefunded: request.creditsCost,
        })
        .where(
          and(
            eq(serviceRequests.id, requestId),
            eq(serviceRequests.status, "open"),
            eq(serviceRequests.stateId, states[0]!.id),
          ),
        )
        .returning();
      if (!cancelled) throw new ConflictException("The request is already being prepared");
      const items = await tx
        .select()
        .from(requestItems)
        .where(eq(requestItems.requestId, requestId));
      for (const item of items)
        await tx
          .update(catalogItems)
          .set({
            stockRemaining: sql`least(${catalogItems.dailyStock}, ${catalogItems.stockRemaining} + ${item.quantity})`,
          })
          .where(
            and(
              eq(catalogItems.id, item.catalogItemId),
              sql`${catalogItems.dailyStock} is not null`,
            ),
          );
      await this.credits.refund(
        tx,
        {
          organizationId,
          clientAccountId: request.clientAccountId,
          personId: request.personId,
          requestId,
          amount: request.creditsCost,
        },
        now,
      );
      await tx.insert(requestEvents).values({
        organizationId,
        requestId,
        stateId: null,
        status: "cancelled",
        actorId,
        occurredAt: now,
      });
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "request.cancelled",
        subject: { type: "request", id: requestId },
        metadata: { creditsRefunded: request.creditsCost },
      });
    });
    this.events.publish({
      type: "cancelled",
      organizationId,
      serviceId: request.serviceId,
      requestId,
      personId: request.personId,
      state,
      status: "cancelled",
    });
    return this.get(organizationId, requestId);
  }

  // ---- Working the queue -----------------------------------------------------------------

  /** Moves a Request to the next state. The last state means delivered. */
  async advance(organizationId: string, actorId: string, requestId: string, now = new Date()) {
    const request = await this.find(organizationId, requestId);
    await this.assertCanWork(organizationId, actorId, request.serviceId);
    if (request.status !== "open") throw new ConflictException("The request is closed");

    const states = await this.statesOf(request.serviceId);
    const index = states.findIndex((s) => s.id === request.stateId);
    const next = states[index + 1];
    if (!next) throw new ConflictException("The request is closed");
    const delivered = index + 1 === states.length - 1;

    await this.db.transaction(async (tx) => {
      // Only the call that still sees the old state moves it, so two people cannot both advance.
      const [moved] = await tx
        .update(serviceRequests)
        .set({
          stateId: next.id,
          status: delivered ? "delivered" : "open",
          updatedAt: now,
          closedAt: delivered ? now : null,
        })
        .where(
          and(
            eq(serviceRequests.id, requestId),
            eq(serviceRequests.stateId, request.stateId),
            eq(serviceRequests.status, "open"),
          ),
        )
        .returning();
      if (!moved) throw new ConflictException("Someone else already moved this request");
      await tx.insert(requestEvents).values({
        organizationId,
        requestId,
        stateId: next.id,
        status: moved.status,
        actorId,
        occurredAt: now,
      });
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "request.advanced",
        subject: { type: "request", id: requestId },
        metadata: { state: next.name },
      });
    });
    this.events.publish({
      type: "advanced",
      organizationId,
      serviceId: request.serviceId,
      requestId,
      personId: request.personId,
      state: next.name,
      status: delivered ? "delivered" : "open",
    });
    return this.get(organizationId, requestId);
  }

  /** Open Requests of a Service, oldest first: what the Fulfillment Team works through. */
  async queue(organizationId: string, actorId: string, serviceId: string) {
    await this.requestable(organizationId, serviceId);
    await this.assertCanWork(organizationId, actorId, serviceId, true);
    const rows = await this.db
      .select({ id: serviceRequests.id })
      .from(serviceRequests)
      .where(and(eq(serviceRequests.serviceId, serviceId), eq(serviceRequests.status, "open")))
      .orderBy(asc(serviceRequests.createdAt));
    return this.detail(
      organizationId,
      rows.map((r) => r.id),
    );
  }

  /** Throws unless the actor may watch the queue. Used before a live stream opens. */
  async assertCanWatch(organizationId: string, actorId: string, serviceId: string) {
    await this.requestable(organizationId, serviceId);
    await this.assertCanWork(organizationId, actorId, serviceId, true);
  }

  // ---- Reading -----------------------------------------------------------------------------

  async get(organizationId: string, requestId: string) {
    await this.find(organizationId, requestId);
    const [request] = await this.detail(organizationId, [requestId]);
    return request!;
  }

  /** A Request as its owner, or someone who can see requests, may read it. */
  async getFor(organizationId: string, actorId: string, requestId: string) {
    const request = await this.get(organizationId, requestId);
    if (
      request.personId !== actorId &&
      !(await this.canSee(organizationId, actorId, request.serviceId, request.clientAccountId))
    )
      throw new NotFoundException("Request not found");
    return request;
  }

  async mine(personId: string) {
    const rows = await this.db
      .select({ id: serviceRequests.id, organizationId: serviceRequests.organizationId })
      .from(serviceRequests)
      .where(eq(serviceRequests.personId, personId))
      .orderBy(desc(serviceRequests.createdAt));
    const out = [];
    for (const row of rows) out.push(...(await this.detail(row.organizationId, [row.id])));
    return out;
  }

  async list(
    organizationId: string,
    filter: {
      serviceId?: string;
      status?: "open" | "delivered" | "cancelled";
      from?: Date;
      to?: Date;
    },
  ) {
    const rows = await this.db
      .select({ id: serviceRequests.id })
      .from(serviceRequests)
      .where(
        and(
          eq(serviceRequests.organizationId, organizationId),
          filter.serviceId ? eq(serviceRequests.serviceId, filter.serviceId) : undefined,
          filter.status ? eq(serviceRequests.status, filter.status) : undefined,
          filter.from ? gte(serviceRequests.createdAt, filter.from) : undefined,
          filter.to ? lte(serviceRequests.createdAt, filter.to) : undefined,
        ),
      )
      .orderBy(desc(serviceRequests.createdAt))
      .limit(500);
    return this.detail(
      organizationId,
      rows.map((r) => r.id),
    );
  }

  // ---- Helpers ------------------------------------------------------------------------------

  private async detail(organizationId: string, ids: string[]) {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({
        request: serviceRequests,
        state: requestStates.name,
        requesterName: people.name,
      })
      .from(serviceRequests)
      .innerJoin(requestStates, eq(requestStates.id, serviceRequests.stateId))
      .innerJoin(people, eq(people.id, serviceRequests.personId))
      .where(
        and(eq(serviceRequests.organizationId, organizationId), inArray(serviceRequests.id, ids)),
      );
    const items = await this.db
      .select()
      .from(requestItems)
      .where(inArray(requestItems.requestId, ids));
    return ids
      .map((id) => rows.find((r) => r.request.id === id))
      .filter((r) => r !== undefined)
      .map((r) => ({
        ...r.request,
        state: r.state,
        requesterName: r.requesterName,
        items: items
          .filter((i) => i.requestId === r.request.id)
          .map(({ catalogItemId, name, quantity, unitCredits }) => ({
            catalogItemId,
            name,
            quantity,
            unitCredits,
          })),
      }));
  }

  private async find(organizationId: string, requestId: string) {
    const [request] = await this.db
      .select()
      .from(serviceRequests)
      .where(
        and(eq(serviceRequests.id, requestId), eq(serviceRequests.organizationId, organizationId)),
      );
    if (!request) throw new NotFoundException("Request not found");
    return request;
  }

  private async requestable(organizationId: string, serviceId: string) {
    const [service] = await this.db
      .select()
      .from(services)
      .where(and(eq(services.id, serviceId), eq(services.organizationId, organizationId)));
    if (!service) throw new NotFoundException("Service not found");
    if (!service.requestable) throw new BadRequestException("This service takes no requests");
    return service;
  }

  private statesOf(serviceId: string) {
    return this.db
      .select()
      .from(requestStates)
      .where(eq(requestStates.serviceId, serviceId))
      .orderBy(asc(requestStates.position));
  }

  private async ensureStates(tx: Tx, organizationId: string, serviceId: string) {
    await tx
      .insert(requestStates)
      .values(
        DEFAULT_STATES.map((name, position) => ({ organizationId, serviceId, position, name })),
      )
      .onConflictDoNothing({ target: [requestStates.serviceId, requestStates.position] });
    return tx
      .select()
      .from(requestStates)
      .where(eq(requestStates.serviceId, serviceId))
      .orderBy(asc(requestStates.position));
  }

  private async permissionsOf(organizationId: string, personId: string) {
    const [row] = await this.db
      .select({ permissions: roles.permissions })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(
        and(eq(memberships.organizationId, organizationId), eq(memberships.personId, personId)),
      );
    return row?.permissions ?? [];
  }

  private async hasPermission(organizationId: string, personId: string, permission: string) {
    return (await this.permissionsOf(organizationId, personId)).includes(permission);
  }

  /** Managers work every queue; people with `requests.fulfil` work the ones they are on. */
  private async assertCanWork(
    organizationId: string,
    actorId: string,
    serviceId: string,
    allowViewers = false,
  ) {
    const permissions = await this.permissionsOf(organizationId, actorId);
    if (permissions.includes("requests.manage")) return;
    if (allowViewers && permissions.includes("requests.view")) return;
    if (permissions.includes("requests.fulfil")) {
      const [onTeam] = await this.db
        .select({ personId: fulfillmentTeamMembers.personId })
        .from(fulfillmentTeamMembers)
        .where(
          and(
            eq(fulfillmentTeamMembers.serviceId, serviceId),
            eq(fulfillmentTeamMembers.personId, actorId),
          ),
        );
      if (onTeam) return;
    }
    throw new ForbiddenException();
  }

  private async canSee(
    organizationId: string,
    actorId: string,
    serviceId: string,
    clientAccountId: string,
  ) {
    try {
      await this.assertCanWork(organizationId, actorId, serviceId, true);
      return true;
    } catch {
      const [owner] = await this.db
        .select({ id: clientAccountMembers.id })
        .from(clientAccountMembers)
        .where(
          and(
            eq(clientAccountMembers.clientAccountId, clientAccountId),
            eq(clientAccountMembers.personId, actorId),
            eq(clientAccountMembers.role, "owner"),
          ),
        );
      return Boolean(owner);
    }
  }
}
