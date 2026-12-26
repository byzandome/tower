import { type Database, json, type Models, mustExist, type Tx } from "../db/client.ts";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import { CatalogService } from "../catalog/catalog.service.ts";
import { assertCustomFields } from "../catalog/custom-fields.ts";
import { CreditsService } from "../credits/credits.service.ts";
import type { Scalars } from "@prisma/orm-postgres/components/runtime";
import { RequestEvents } from "./request-events.ts";

export const DEFAULT_STATES = ["Requested", "Accepted", "Delivered"];

export interface CreateRequestInput {
  serviceId: string;
  clientAccountId: string;
  items: { catalogItemId: string; quantity: number }[];
  note?: string;
  fields: Record<string, unknown>;
}

export class RequestsService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
    private readonly credits: CreditsService = inject(CreditsService),
    private readonly catalog: CatalogService = inject(CatalogService),
    private readonly events: RequestEvents = inject(RequestEvents),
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
          mustExist(
            await tx.orm.public.RequestStates.where({ id: existing.id }).updateFirst({ name }),
          );
        } else {
          await tx.orm.public.RequestStates.create({ organizationId, serviceId, position, name });
        }
      }
      const dropped = current.filter((s) => s.position >= trimmed.length);
      if (dropped.length > 0) {
        const droppedIds = dropped.map((s) => s.id);
        const used = await tx.orm.public.ServiceRequests.where({ status: "open" })
          .where((r) => r.stateId.in(droppedIds))
          .select("id")
          .first();
        if (used) throw new ConflictException("Open requests are still in a state you remove");
        const history = await tx.orm.public.ServiceRequests.where((r) => r.stateId.in(droppedIds))
          .select("id")
          .first();
        if (history) throw new ConflictException("Delivered requests ended in a state you remove");
        await tx.orm.public.RequestStates.where((r) => r.id.in(droppedIds)).deleteAndCount();
      }
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "request_states.set",
        subject: { type: "service", id: serviceId },
        metadata: { count: trimmed.length },
      });
      return tx.orm.public.RequestStates.where({ serviceId })
        .orderBy((r) => r.position.asc())
        .all();
    });
  }

  async team(organizationId: string, serviceId: string) {
    await this.requestable(organizationId, serviceId);
    const rows = await this.db.orm.public.FulfillmentTeamMembers.where({ serviceId })
      .select("personId")
      .include("person", (r) => r.select("name"))
      .orderBy((r) => r.person!.name.asc())
      .all();
    return rows.map((r) => ({ personId: r.personId, name: r.person!.name }));
  }

  /** Replaces the whole team. Only Staff of the Organization can be on it. */
  async setTeam(organizationId: string, actorId: string, serviceId: string, personIds: string[]) {
    await this.requestable(organizationId, serviceId);
    const unique = [...new Set(personIds)];
    if (unique.length > 0) {
      const staff = (
        await this.db.orm.public.Memberships.where({ organizationId })
          .where((r) => r.personId.in(unique))
          .aggregate((agg) => ({ total: agg.count() }))
      ).total;
      if (staff !== unique.length)
        throw new BadRequestException("Everyone on the team must be staff of the organization");
    }
    await this.db.transaction(async (tx) => {
      await tx.orm.public.FulfillmentTeamMembers.where({ serviceId }).deleteAndCount();
      if (unique.length > 0)
        await tx.orm.public.FulfillmentTeamMembers.createAndCount(
          unique.map((personId) => ({ organizationId, serviceId, personId })),
        );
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

    const member = await this.db.orm.public.ClientAccountMembers.where({
      organizationId,
      clientAccountId: input.clientAccountId,
      personId,
    })
      .select("id")
      .first();
    if (!member) throw new ForbiddenException("You are not a member of that account");
    const serves = await this.db.orm.public.ClientAccountBuildings.where({
      clientAccountId: input.clientAccountId,
      buildingId: service.buildingId,
    })
      .select("buildingId")
      .first();
    if (!serves)
      throw new ForbiddenException("This account does not consume services in that building");

    if (new Set(input.items.map((i) => i.catalogItemId)).size !== input.items.length)
      throw new BadRequestException("List each item once and set its quantity");
    await assertCustomFields(this.db, service.id, input.fields);
    await this.catalog.resetDueStock(now, service.id);

    const created = await this.db.transaction(async (tx) => {
      const states = await this.ensureStates(tx, organizationId, service.id);
      const first = states[0]!;

      const lines: { item: Scalars<Models.public_CatalogItems>; quantity: number }[] = [];
      for (const wanted of input.items) {
        const item = await tx.orm.public.CatalogItems.where({
          id: wanted.catalogItemId,
          serviceId: service.id,
          organizationId,
        }).first();
        if (!item || !item.active) throw new BadRequestException("An item is not available");
        // The conditional update takes the stock or fails, so two orders cannot take the last one.
        const take = tx.raw.sql`
          UPDATE catalog_items SET stock_remaining = stock_remaining - ${wanted.quantity}
          WHERE id = ${item.id}::uuid
            AND (stock_remaining IS NULL OR stock_remaining >= ${wanted.quantity})`
          .affectedCount()
          .build();
        if ((await tx.execute(take)).affectedRows === 0)
          throw new ConflictException(`Not enough ${item.name} left`);
        lines.push({ item, quantity: wanted.quantity });
      }
      const creditsCost = lines.reduce((sum, l) => sum + l.item.priceCredits * l.quantity, 0);

      const request = await tx.orm.public.ServiceRequests.create({
        organizationId,
        serviceId: service.id,
        clientAccountId: input.clientAccountId,
        personId,
        stateId: first.id,
        note: input.note ?? null,
        fields: json(input.fields),
        creditsCost,
      });
      if (lines.length > 0)
        await tx.orm.public.RequestItems.createAndCount(
          lines.map((l) => ({
            organizationId,
            requestId: request.id,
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
          requestId: request.id,
          amount: creditsCost,
        },
        now,
      );
      await tx.orm.public.RequestEvents.create({
        organizationId,
        requestId: request.id,
        stateId: first.id,
        status: "open",
        actorId: personId,
        occurredAt: now,
      });
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId },
        action: "request.created",
        subject: { type: "request", id: request.id },
        metadata: { serviceId: service.id, creditsCost },
      });
      return { request, state: first.name };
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
    const owner = await this.db.orm.public.ClientAccountMembers.where({
      clientAccountId: request.clientAccountId,
      personId: actorId,
      role: "owner",
    })
      .select("id")
      .first();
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
      const cancelled = await tx.orm.public.ServiceRequests.where({
        id: requestId,
        status: "open",
        stateId: states[0]!.id,
      }).updateAndCount({
        status: "cancelled",
        closedAt: now,
        updatedAt: now,
        creditsRefunded: request.creditsCost,
      });
      if (cancelled === 0) throw new ConflictException("The request is already being prepared");
      const items = await tx.orm.public.RequestItems.where({ requestId }).all();
      for (const item of items) {
        const giveBack = tx.raw.sql`
          UPDATE catalog_items
          SET stock_remaining = least(daily_stock, stock_remaining + ${item.quantity})
          WHERE id = ${item.catalogItemId}::uuid AND daily_stock IS NOT NULL`
          .affectedCount()
          .build();
        await tx.execute(giveBack);
      }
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
      await tx.orm.public.RequestEvents.create({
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
      const status = delivered ? "delivered" : "open";
      const moved = await tx.orm.public.ServiceRequests.where({
        id: requestId,
        stateId: request.stateId,
        status: "open",
      }).updateAndCount({
        stateId: next.id,
        status,
        updatedAt: now,
        closedAt: delivered ? now : null,
      });
      if (moved === 0) throw new ConflictException("Someone else already moved this request");
      await tx.orm.public.RequestEvents.create({
        organizationId,
        requestId,
        stateId: next.id,
        status,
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
    const rows = await this.db.orm.public.ServiceRequests.where({ serviceId, status: "open" })
      .select("id")
      .orderBy((r) => r.createdAt.asc())
      .all();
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
    const rows = await this.db.orm.public.ServiceRequests.where({ personId })
      .select("id", "organizationId")
      .orderBy((r) => r.createdAt.desc())
      .all();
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
    const rows = await this.db.orm.public.ServiceRequests.where({ organizationId })
      .with((q) => filter.serviceId && q.where({ serviceId: filter.serviceId }))
      .with((q) => filter.status && q.where({ status: filter.status }))
      .with((q) => filter.from && q.where((r) => r.createdAt.gte(filter.from!)))
      .with((q) => filter.to && q.where((r) => r.createdAt.lte(filter.to!)))
      .select("id")
      .orderBy((r) => r.createdAt.desc())
      .limit(500)
      .all();
    return this.detail(
      organizationId,
      rows.map((r) => r.id),
    );
  }

  // ---- Helpers ------------------------------------------------------------------------------

  private async detail(organizationId: string, ids: string[]) {
    if (ids.length === 0) return [];
    const rows = await this.db.orm.public.ServiceRequests.where({ organizationId })
      .where((r) => r.id.in(ids))
      .include("state", (r) => r.select("name"))
      .include("person", (r) => r.select("name"))
      .include("requestItems", (r) => r.select("catalogItemId", "name", "quantity", "unitCredits"))
      .all();
    return ids
      .map((id) => rows.find((r) => r.id === id))
      .filter((r) => r !== undefined)
      .map(({ state, person, requestItems, ...request }) => ({
        ...request,
        state: state!.name,
        requesterName: person!.name,
        items: requestItems,
      }));
  }

  private async find(organizationId: string, requestId: string) {
    const request = await this.db.orm.public.ServiceRequests.where({
      id: requestId,
      organizationId,
    }).first();
    if (!request) throw new NotFoundException("Request not found");
    return request;
  }

  private async requestable(organizationId: string, serviceId: string) {
    const service = await this.db.orm.public.Services.where({
      id: serviceId,
      organizationId,
    }).first();
    if (!service) throw new NotFoundException("Service not found");
    if (!service.requestable) throw new BadRequestException("This service takes no requests");
    return service;
  }

  private statesOf(serviceId: string) {
    return this.db.orm.public.RequestStates.where({ serviceId })
      .orderBy((r) => r.position.asc())
      .all();
  }

  private async ensureStates(tx: Tx, organizationId: string, serviceId: string) {
    await tx.orm.public.RequestStates.createAndCount(
      DEFAULT_STATES.map((name, position) => ({ organizationId, serviceId, position, name })),
      { onConflict: "skip" },
    );
    return tx.orm.public.RequestStates.where({ serviceId })
      .orderBy((r) => r.position.asc())
      .all();
  }

  private async permissionsOf(organizationId: string, personId: string) {
    const row = await this.db.orm.public.Memberships.where({ organizationId, personId })
      .include("role", (r) => r.select("permissions"))
      .first();
    return row?.role!.permissions ?? [];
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
      const onTeam = await this.db.orm.public.FulfillmentTeamMembers.where({
        serviceId,
        personId: actorId,
      })
        .select("personId")
        .first();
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
      const owner = await this.db.orm.public.ClientAccountMembers.where({
        clientAccountId,
        personId: actorId,
        role: "owner",
      })
        .select("id")
        .first();
      return Boolean(owner);
    }
  }
}
