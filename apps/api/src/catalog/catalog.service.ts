import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  type CustomFieldType,
  buildings,
  cancellationTiers,
  catalogItems,
  resources,
  serviceCustomFields,
  services,
} from "../db/schema/index.ts";
import { isUniqueViolation } from "../db/errors.ts";

type Scope = { organizationId: string; actorId: string };
type Executor = Pick<Database, "select" | "insert" | "update" | "delete">;

export interface BookingRules {
  slotMinutes: number;
  creditsPerSlot: number;
  minSlots: number;
  maxSlots: number;
  advanceDays: number;
  leadMinutes: number;
  bufferMinutes: number;
}

export interface ServiceInput {
  name: string;
  description?: string;
  reservable: boolean;
  requestable: boolean;
  active?: boolean;
  booking?: BookingRules;
}

export interface ItemInput {
  name: string;
  description?: string;
  priceCredits: number;
  /** Omit for unlimited stock. */
  dailyStock?: number | null;
  active?: boolean;
}

/** The Building's calendar day, YYYY-MM-DD, at the given instant. */
export const localDay = (timeZone: string, now: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);

@Injectable()
export class CatalogService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  // ---- Services -------------------------------------------------------------------------

  async createService(scope: Scope, buildingId: string, input: ServiceInput) {
    this.checkService(input);
    const [building] = await this.db
      .select({ id: buildings.id })
      .from(buildings)
      .where(and(eq(buildings.id, buildingId), eq(buildings.organizationId, scope.organizationId)));
    if (!building) throw new NotFoundException("Building not found");
    return this.write(scope, "service.created", async (tx) => {
      const [service] = await tx
        .insert(services)
        .values({ organizationId: scope.organizationId, buildingId, ...this.serviceColumns(input) })
        .returning();
      return { subject: service!.id, result: service! };
    });
  }

  async updateService(scope: Scope, serviceId: string, input: ServiceInput) {
    this.checkService(input);
    await this.findService(scope.organizationId, serviceId);
    return this.write(scope, "service.updated", async (tx) => {
      const [service] = await tx
        .update(services)
        .set(this.serviceColumns(input))
        .where(and(eq(services.id, serviceId), eq(services.organizationId, scope.organizationId)))
        .returning();
      return { subject: serviceId, result: service! };
    });
  }

  listServices(organizationId: string, buildingId?: string) {
    return this.db
      .select()
      .from(services)
      .where(
        and(
          eq(services.organizationId, organizationId),
          buildingId ? eq(services.buildingId, buildingId) : undefined,
        ),
      )
      .orderBy(asc(services.name));
  }

  /** One Service with everything configured on it. Applies any due daily stock reset first. */
  async getService(organizationId: string, serviceId: string, now = new Date()) {
    const service = await this.findService(organizationId, serviceId);
    await this.resetDueStock(now, serviceId);
    const [serviceResources, items, tiers, fields] = await Promise.all([
      this.db
        .select()
        .from(resources)
        .where(eq(resources.serviceId, serviceId))
        .orderBy(asc(resources.name)),
      this.db
        .select()
        .from(catalogItems)
        .where(eq(catalogItems.serviceId, serviceId))
        .orderBy(asc(catalogItems.name)),
      this.db
        .select()
        .from(cancellationTiers)
        .where(eq(cancellationTiers.serviceId, serviceId))
        .orderBy(asc(cancellationTiers.hoursBefore)),
      this.db
        .select()
        .from(serviceCustomFields)
        .where(eq(serviceCustomFields.serviceId, serviceId))
        .orderBy(asc(serviceCustomFields.position)),
    ]);
    return {
      ...service,
      resources: serviceResources,
      items,
      cancellationPolicy: tiers,
      customFields: fields,
    };
  }

  // ---- Resources ------------------------------------------------------------------------

  async addResource(scope: Scope, serviceId: string, input: { name: string; capacity: number }) {
    const service = await this.findService(scope.organizationId, serviceId);
    if (!service.reservable)
      throw new BadRequestException("Only reservable services have resources");
    return this.write(
      scope,
      "resource.created",
      async (tx) => {
        const [resource] = await tx
          .insert(resources)
          .values({ organizationId: scope.organizationId, serviceId, ...input })
          .returning();
        return { subject: resource!.id, result: resource!, metadata: { serviceId } };
      },
      "A resource with this name already exists",
    );
  }

  async updateResource(
    scope: Scope,
    serviceId: string,
    resourceId: string,
    input: { name: string; capacity: number; active: boolean },
  ) {
    await this.findService(scope.organizationId, serviceId);
    return this.write(
      scope,
      "resource.updated",
      async (tx) => {
        const [resource] = await tx
          .update(resources)
          .set(input)
          .where(and(eq(resources.id, resourceId), eq(resources.serviceId, serviceId)))
          .returning();
        if (!resource) throw new NotFoundException("Resource not found");
        return { subject: resourceId, result: resource, metadata: { serviceId } };
      },
      "A resource with this name already exists",
    );
  }

  // ---- Catalog Items --------------------------------------------------------------------

  async addItem(scope: Scope, serviceId: string, input: ItemInput, now = new Date()) {
    const { service, timeZone } = await this.findWithZone(scope.organizationId, serviceId);
    if (!service.requestable) throw new BadRequestException("Only requestable services have items");
    const dailyStock = input.dailyStock ?? null;
    return this.write(
      scope,
      "catalog_item.created",
      async (tx) => {
        const [item] = await tx
          .insert(catalogItems)
          .values({
            organizationId: scope.organizationId,
            serviceId,
            name: input.name,
            description: input.description ?? null,
            priceCredits: input.priceCredits,
            dailyStock,
            stockRemaining: dailyStock,
            lastResetOn: dailyStock === null ? null : localDay(timeZone, now),
            active: input.active ?? true,
          })
          .returning();
        return { subject: item!.id, result: item!, metadata: { serviceId } };
      },
      "An item with this name already exists",
    );
  }

  async updateItem(
    scope: Scope,
    serviceId: string,
    itemId: string,
    input: ItemInput,
    now = new Date(),
  ) {
    const { timeZone } = await this.findWithZone(scope.organizationId, serviceId);
    return this.write(
      scope,
      "catalog_item.updated",
      async (tx) => {
        const [current] = await tx
          .select()
          .from(catalogItems)
          .where(and(eq(catalogItems.id, itemId), eq(catalogItems.serviceId, serviceId)));
        if (!current) throw new NotFoundException("Item not found");
        const dailyStock = input.dailyStock ?? null;
        // Changing the daily amount refills the item; leaving it alone keeps what is left today.
        const refill = dailyStock !== current.dailyStock;
        const [item] = await tx
          .update(catalogItems)
          .set({
            name: input.name,
            description: input.description ?? null,
            priceCredits: input.priceCredits,
            dailyStock,
            stockRemaining: refill ? dailyStock : current.stockRemaining,
            lastResetOn:
              dailyStock === null ? null : refill ? localDay(timeZone, now) : current.lastResetOn,
            active: input.active ?? current.active,
          })
          .where(eq(catalogItems.id, itemId))
          .returning();
        return { subject: itemId, result: item!, metadata: { serviceId } };
      },
      "An item with this name already exists",
    );
  }

  /**
   * Refills every item whose Building has started a new local day since its last reset.
   * Safe to call at any time and by several processes: the update only touches stale rows.
   */
  async resetDueStock(now = new Date(), serviceId?: string) {
    const rows = await this.db
      .select({
        id: catalogItems.id,
        dailyStock: catalogItems.dailyStock,
        lastResetOn: catalogItems.lastResetOn,
        timeZone: buildings.timeZone,
      })
      .from(catalogItems)
      .innerJoin(services, eq(services.id, catalogItems.serviceId))
      .innerJoin(buildings, eq(buildings.id, services.buildingId))
      .where(
        and(
          isNotNull(catalogItems.dailyStock),
          serviceId ? eq(catalogItems.serviceId, serviceId) : undefined,
        ),
      );
    let refilled = 0;
    for (const row of rows) {
      const today = localDay(row.timeZone, now);
      if (row.lastResetOn !== null && row.lastResetOn >= today) continue;
      await this.db
        .update(catalogItems)
        .set({ stockRemaining: row.dailyStock, lastResetOn: today })
        .where(eq(catalogItems.id, row.id));
      refilled++;
    }
    return refilled;
  }

  // ---- Cancellation policy and custom fields (replaced as a whole) -----------------------

  async setCancellationPolicy(
    scope: Scope,
    serviceId: string,
    tiers: { hoursBefore: number; refundPercent: number }[],
  ) {
    const service = await this.findService(scope.organizationId, serviceId);
    if (!service.reservable) throw new BadRequestException("Only reservable services cancel");
    if (new Set(tiers.map((t) => t.hoursBefore)).size !== tiers.length)
      throw new BadRequestException("Each threshold can appear once");
    // Cancelling earlier must never refund less than cancelling later.
    const sorted = [...tiers].sort((a, b) => b.hoursBefore - a.hoursBefore);
    if (sorted.some((t, i) => i > 0 && t.refundPercent > sorted[i - 1]!.refundPercent))
      throw new BadRequestException("Earlier cancellations cannot refund less than later ones");
    await this.write(scope, "service.cancellation_policy_changed", async (tx) => {
      await tx.delete(cancellationTiers).where(eq(cancellationTiers.serviceId, serviceId));
      if (tiers.length > 0)
        await tx
          .insert(cancellationTiers)
          .values(tiers.map((t) => ({ organizationId: scope.organizationId, serviceId, ...t })));
      return { subject: serviceId, result: null, metadata: { tiers: tiers.length } };
    });
    return this.getService(scope.organizationId, serviceId);
  }

  async setCustomFields(
    scope: Scope,
    serviceId: string,
    fields: {
      key: string;
      label: string;
      type: CustomFieldType;
      required?: boolean;
      options?: string[];
    }[],
  ) {
    await this.findService(scope.organizationId, serviceId);
    if (new Set(fields.map((f) => f.key)).size !== fields.length)
      throw new BadRequestException("Each field key can appear once");
    if (fields.some((f) => f.type === "select" && !f.options?.length))
      throw new BadRequestException("Select fields need options");
    await this.write(scope, "service.custom_fields_changed", async (tx) => {
      await tx.delete(serviceCustomFields).where(eq(serviceCustomFields.serviceId, serviceId));
      if (fields.length > 0)
        await tx.insert(serviceCustomFields).values(
          fields.map((f, position) => ({
            organizationId: scope.organizationId,
            serviceId,
            key: f.key,
            label: f.label,
            type: f.type,
            required: f.required ?? false,
            options: f.type === "select" ? f.options! : null,
            position,
          })),
        );
      return { subject: serviceId, result: null, metadata: { fields: fields.length } };
    });
    return this.getService(scope.organizationId, serviceId);
  }

  // ---- Helpers --------------------------------------------------------------------------

  private checkService(input: ServiceInput) {
    if (!input.reservable && !input.requestable)
      throw new BadRequestException("A service must be reservable, requestable, or both");
    if (input.reservable && !input.booking)
      throw new BadRequestException("Reservable services need booking rules");
    if (input.booking && input.booking.maxSlots < input.booking.minSlots)
      throw new BadRequestException("maxSlots cannot be below minSlots");
  }

  private serviceColumns(input: ServiceInput) {
    const b = input.reservable ? input.booking! : undefined;
    return {
      name: input.name,
      description: input.description ?? null,
      reservable: input.reservable,
      requestable: input.requestable,
      active: input.active ?? true,
      slotMinutes: b?.slotMinutes ?? null,
      creditsPerSlot: b?.creditsPerSlot ?? null,
      minSlots: b?.minSlots ?? null,
      maxSlots: b?.maxSlots ?? null,
      advanceDays: b?.advanceDays ?? null,
      leadMinutes: b?.leadMinutes ?? null,
      bufferMinutes: b?.bufferMinutes ?? null,
    };
  }

  /** Runs the change and its Audit Record in one transaction; maps a duplicate to 409. */
  private async write<T>(
    scope: Scope,
    action: string,
    run: (
      tx: Executor,
    ) => Promise<{ subject: string; result: T; metadata?: Record<string, unknown> }>,
    duplicateMessage = "A service with this name already exists in the building",
  ): Promise<T> {
    try {
      return await this.db.transaction(async (tx) => {
        const { subject, result, metadata } = await run(tx);
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action,
          subject: { type: action.split(".")[0]!, id: subject },
          metadata,
        });
        return result;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(duplicateMessage);
      throw error;
    }
  }

  private async findService(organizationId: string, serviceId: string) {
    const [service] = await this.db
      .select()
      .from(services)
      .where(and(eq(services.id, serviceId), eq(services.organizationId, organizationId)));
    if (!service) throw new NotFoundException("Service not found");
    return service;
  }

  private async findWithZone(organizationId: string, serviceId: string) {
    const service = await this.findService(organizationId, serviceId);
    const [building] = await this.db
      .select({ timeZone: buildings.timeZone })
      .from(buildings)
      .where(eq(buildings.id, service.buildingId));
    return { service, timeZone: building!.timeZone };
  }
}
