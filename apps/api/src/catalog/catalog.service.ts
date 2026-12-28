import { type Database, mustExist, type Tx } from "../db/client.ts";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { BadRequestException, ConflictException, NotFoundException } from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import type { CustomFieldType } from "../db/enums.ts";
import { isUniqueViolation } from "../db/errors.ts";

type Scope = { organizationId: string; actorId: string };

export interface BookingRules {
  slotMinutes: number;
  /** Omit for a service that is reserved but not paid, such as a common area. */
  pricePerSlotCents?: number;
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
  /** Omit for free. */
  priceCents?: number;
  /** Omit for unlimited stock. */
  dailyStock?: number | null;
  active?: boolean;
}

/** The Building's calendar day, YYYY-MM-DD, at the given instant. */
export const localDay = (timeZone: string, now: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);

export class CatalogService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  // ---- Services -------------------------------------------------------------------------

  /** With its Resources, if they are given: both are created or neither is. */
  async createService(
    scope: Scope,
    buildingId: string,
    input: ServiceInput,
    resources: { name: string; capacity: number }[] = [],
  ) {
    this.checkService(input);
    if (resources.length > 0 && !input.reservable)
      throw new BadRequestException("Only reservable services have resources");
    if (new Set(resources.map(({ name }) => name)).size !== resources.length)
      throw new BadRequestException("Each resource name can appear once");
    const building = await this.db.orm.public.Buildings.where({
      id: buildingId,
      organizationId: scope.organizationId,
    })
      .select("id")
      .first();
    if (!building) throw new NotFoundException("Building not found");
    return this.write(scope, "service.created", async (tx) => {
      const service = await tx.orm.public.Services.create({
        organizationId: scope.organizationId,
        buildingId,
        ...this.serviceColumns(input),
      });
      for (const resource of resources) {
        const created = await tx.orm.public.Resources.create({
          organizationId: scope.organizationId,
          serviceId: service.id,
          ...resource,
        });
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "resource.created",
          subject: { type: "resource", id: created.id },
          metadata: { serviceId: service.id },
        });
      }
      return { subject: service.id, result: service };
    });
  }

  async updateService(scope: Scope, serviceId: string, input: ServiceInput) {
    this.checkService(input);
    await this.findService(scope.organizationId, serviceId);
    return this.write(scope, "service.updated", async (tx) => {
      const service = mustExist(
        await tx.orm.public.Services.where({ id: serviceId }).updateFirst(
          this.serviceColumns(input),
        ),
      );
      return { subject: serviceId, result: service };
    });
  }

  listServices(organizationId: string, buildingId?: string) {
    return this.db.orm.public.Services.where({ organizationId })
      .with((q) => buildingId && q.where({ buildingId }))
      .include("resources", (r) =>
        r.select("id", "name", "capacity", "active").orderBy((r) => r.name.asc()),
      )
      .orderBy((r) => r.name.asc())
      .all();
  }

  /** One Service with everything configured on it. Applies any due daily stock reset first. */
  async getService(organizationId: string, serviceId: string, now = new Date()) {
    const service = await this.findService(organizationId, serviceId);
    await this.resetDueStock(now, serviceId);
    const [serviceResources, items, tiers, fields] = await Promise.all([
      this.db.orm.public.Resources.where({ serviceId })
        .orderBy((r) => r.name.asc())
        .all(),
      this.db.orm.public.CatalogItems.where({ serviceId })
        .orderBy((r) => r.name.asc())
        .all(),
      this.db.orm.public.CancellationTiers.where({ serviceId })
        .orderBy((r) => r.hoursBefore.asc())
        .all(),
      this.db.orm.public.ServiceCustomFields.where({ serviceId })
        .orderBy((r) => r.position.asc())
        .all(),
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
        const resource = await tx.orm.public.Resources.create({
          organizationId: scope.organizationId,
          serviceId,
          ...input,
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
        const current = await tx.orm.public.Resources.where({ id: resourceId, serviceId }).first();
        if (!current) throw new NotFoundException("Resource not found");
        const resource = mustExist(
          await tx.orm.public.Resources.where({ id: resourceId }).updateFirst(input),
        );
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
        const item = await tx.orm.public.CatalogItems.create({
          organizationId: scope.organizationId,
          serviceId,
          name: input.name,
          description: input.description ?? null,
          priceCents: input.priceCents ?? 0,
          dailyStock,
          stockRemaining: dailyStock,
          lastResetOn: dailyStock === null ? null : localDay(timeZone, now),
          active: input.active ?? true,
        });
        return { subject: item.id, result: item, metadata: { serviceId } };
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
        const current = await tx.orm.public.CatalogItems.where({ id: itemId, serviceId }).first();
        if (!current) throw new NotFoundException("Item not found");
        const dailyStock = input.dailyStock ?? null;
        // Changing the daily amount refills the item; leaving it alone keeps what is left today.
        const refill = dailyStock !== current.dailyStock;
        const item = mustExist(
          await tx.orm.public.CatalogItems.where({ id: itemId }).updateFirst({
            name: input.name,
            description: input.description ?? null,
            priceCents: input.priceCents ?? 0,
            dailyStock,
            stockRemaining: refill ? dailyStock : current.stockRemaining,
            lastResetOn:
              dailyStock === null ? null : refill ? localDay(timeZone, now) : current.lastResetOn,
            active: input.active ?? current.active,
          }),
        );
        return { subject: itemId, result: item, metadata: { serviceId } };
      },
      "An item with this name already exists",
    );
  }

  /**
   * Refills every item whose Building has started a new local day since its last reset.
   * Safe to call at any time and by several processes: the update only touches stale rows.
   */
  async resetDueStock(now = new Date(), serviceId?: string) {
    const rows = await this.db.orm.public.CatalogItems.where((r) => r.dailyStock.isNotNull())
      .with((q) => serviceId && q.where({ serviceId }))
      .select("id", "dailyStock", "lastResetOn")
      .include("service", (r) => r.include("building", (r) => r.select("timeZone")))
      .all();
    let refilled = 0;
    for (const row of rows) {
      const today = localDay(row.service!.building!.timeZone, now);
      if (row.lastResetOn !== null && row.lastResetOn >= today) continue;
      mustExist(
        await this.db.orm.public.CatalogItems.where({ id: row.id }).updateFirst({
          stockRemaining: row.dailyStock,
          lastResetOn: today,
        }),
      );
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
      await tx.orm.public.CancellationTiers.where({ serviceId }).deleteAndCount();
      if (tiers.length > 0)
        await tx.orm.public.CancellationTiers.createAndCount(
          tiers.map((t) => ({ organizationId: scope.organizationId, serviceId, ...t })),
        );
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
      await tx.orm.public.ServiceCustomFields.where({ serviceId }).deleteAndCount();
      if (fields.length > 0)
        await tx.orm.public.ServiceCustomFields.createAndCount(
          fields.map((f, position) => ({
            organizationId: scope.organizationId,
            serviceId,
            key: f.key,
            label: f.label,
            type: f.type,
            required: f.required ?? false,
            options: f.type === "select" ? f.options! : undefined,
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
      pricePerSlotCents: b ? (b.pricePerSlotCents ?? 0) : null,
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
    const service = await this.db.orm.public.Services.where({
      id: serviceId,
      organizationId,
    }).first();
    if (!service) throw new NotFoundException("Service not found");
    return service;
  }

  private async findWithZone(organizationId: string, serviceId: string) {
    const service = await this.findService(organizationId, serviceId);
    const building = await this.db.orm.public.Buildings.whereUnique({ id: service.buildingId })
      .select("timeZone")
      .firstOrThrow();
    return { service, timeZone: building.timeZone };
  }
}
