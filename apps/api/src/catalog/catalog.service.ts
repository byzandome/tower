import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { BadRequestException, ConflictException, NotFoundException } from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import { dateToDay, dayToDate } from "../db/calendar.ts";
import type { Database, Tx } from "../db/client.ts";
import type { CustomFieldType } from "../db/enums.ts";
import { isUniqueViolation } from "../db/errors.ts";

type Scope = { organizationId: string; actorId: string };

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

/** A catalog item as the API shows it: the reset day as `YYYY-MM-DD`. */
const withDay = <T extends { lastResetOn: Date | null }>(item: T) => ({
  ...item,
  lastResetOn: item.lastResetOn ? dateToDay(item.lastResetOn) : null,
});

export class CatalogService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  // ---- Services -------------------------------------------------------------------------

  async createService(scope: Scope, buildingId: string, input: ServiceInput) {
    this.checkService(input);
    const building = await this.db.buildings.findFirst({
      where: { id: buildingId, organizationId: scope.organizationId },
      select: { id: true },
    });
    if (!building) throw new NotFoundException("Building not found");
    return this.write(scope, "service.created", async (tx) => {
      const service = await tx.services.create({
        data: { organizationId: scope.organizationId, buildingId, ...this.serviceColumns(input) },
      });
      return { subject: service.id, result: service };
    });
  }

  async updateService(scope: Scope, serviceId: string, input: ServiceInput) {
    this.checkService(input);
    await this.findService(scope.organizationId, serviceId);
    return this.write(scope, "service.updated", async (tx) => {
      const service = await tx.services.update({
        where: { id: serviceId },
        data: this.serviceColumns(input),
      });
      return { subject: serviceId, result: service };
    });
  }

  listServices(organizationId: string, buildingId?: string) {
    return this.db.services.findMany({
      where: { organizationId, ...(buildingId ? { buildingId } : {}) },
      orderBy: { name: "asc" },
    });
  }

  /** One Service with everything configured on it. Applies any due daily stock reset first. */
  async getService(organizationId: string, serviceId: string, now = new Date()) {
    const service = await this.findService(organizationId, serviceId);
    await this.resetDueStock(now, serviceId);
    const [serviceResources, items, tiers, fields] = await Promise.all([
      this.db.resources.findMany({ where: { serviceId }, orderBy: { name: "asc" } }),
      this.db.catalogItems.findMany({ where: { serviceId }, orderBy: { name: "asc" } }),
      this.db.cancellationTiers.findMany({ where: { serviceId }, orderBy: { hoursBefore: "asc" } }),
      this.db.serviceCustomFields.findMany({ where: { serviceId }, orderBy: { position: "asc" } }),
    ]);
    return {
      ...service,
      resources: serviceResources,
      items: items.map(withDay),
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
        const resource = await tx.resources.create({
          data: { organizationId: scope.organizationId, serviceId, ...input },
        });
        return { subject: resource.id, result: resource, metadata: { serviceId } };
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
        const current = await tx.resources.findFirst({ where: { id: resourceId, serviceId } });
        if (!current) throw new NotFoundException("Resource not found");
        const resource = await tx.resources.update({ where: { id: resourceId }, data: input });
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
        const item = await tx.catalogItems.create({
          data: {
            organizationId: scope.organizationId,
            serviceId,
            name: input.name,
            description: input.description ?? null,
            priceCredits: input.priceCredits,
            dailyStock,
            stockRemaining: dailyStock,
            lastResetOn: dailyStock === null ? null : dayToDate(localDay(timeZone, now)),
            active: input.active ?? true,
          },
        });
        return { subject: item.id, result: withDay(item), metadata: { serviceId } };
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
        const current = await tx.catalogItems.findFirst({ where: { id: itemId, serviceId } });
        if (!current) throw new NotFoundException("Item not found");
        const dailyStock = input.dailyStock ?? null;
        // Changing the daily amount refills the item; leaving it alone keeps what is left today.
        const refill = dailyStock !== current.dailyStock;
        const item = await tx.catalogItems.update({
          where: { id: itemId },
          data: {
            name: input.name,
            description: input.description ?? null,
            priceCredits: input.priceCredits,
            dailyStock,
            stockRemaining: refill ? dailyStock : current.stockRemaining,
            lastResetOn:
              dailyStock === null
                ? null
                : refill
                  ? dayToDate(localDay(timeZone, now))
                  : current.lastResetOn,
            active: input.active ?? current.active,
          },
        });
        return { subject: itemId, result: withDay(item), metadata: { serviceId } };
      },
      "An item with this name already exists",
    );
  }

  /**
   * Refills every item whose Building has started a new local day since its last reset.
   * Safe to call at any time and by several processes: the update only touches stale rows.
   */
  async resetDueStock(now = new Date(), serviceId?: string) {
    const rows = await this.db.catalogItems.findMany({
      where: { dailyStock: { not: null }, ...(serviceId ? { serviceId } : {}) },
      select: {
        id: true,
        dailyStock: true,
        lastResetOn: true,
        service: { select: { building: { select: { timeZone: true } } } },
      },
    });
    let refilled = 0;
    for (const row of rows) {
      const today = localDay(row.service.building.timeZone, now);
      if (row.lastResetOn !== null && dateToDay(row.lastResetOn) >= today) continue;
      await this.db.catalogItems.update({
        where: { id: row.id },
        data: { stockRemaining: row.dailyStock, lastResetOn: dayToDate(today) },
      });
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
      await tx.cancellationTiers.deleteMany({ where: { serviceId } });
      if (tiers.length > 0)
        await tx.cancellationTiers.createMany({
          data: tiers.map((t) => ({ organizationId: scope.organizationId, serviceId, ...t })),
        });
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
      await tx.serviceCustomFields.deleteMany({ where: { serviceId } });
      if (fields.length > 0)
        await tx.serviceCustomFields.createMany({
          data: fields.map((f, position) => ({
            organizationId: scope.organizationId,
            serviceId,
            key: f.key,
            label: f.label,
            type: f.type,
            required: f.required ?? false,
            options: f.type === "select" ? f.options! : undefined,
            position,
          })),
        });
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
    run: (tx: Tx) => Promise<{ subject: string; result: T; metadata?: Record<string, unknown> }>,
    duplicateMessage = "A service with this name already exists in the building",
  ): Promise<T> {
    try {
      return await this.db.$transaction(async (tx) => {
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
    const service = await this.db.services.findFirst({ where: { id: serviceId, organizationId } });
    if (!service) throw new NotFoundException("Service not found");
    return service;
  }

  private async findWithZone(organizationId: string, serviceId: string) {
    const service = await this.findService(organizationId, serviceId);
    const building = await this.db.buildings.findUniqueOrThrow({
      where: { id: service.buildingId },
      select: { timeZone: true },
    });
    return { service, timeZone: building.timeZone };
  }
}
