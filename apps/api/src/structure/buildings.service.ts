import { type Database, mustExist } from "../db/client.ts";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { BadRequestException, ConflictException, NotFoundException } from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import type { BuildingType } from "../db/enums.ts";
import { isUniqueViolation } from "../db/errors.ts";
import { isRealDay, isTimeZone } from "./time.ts";

type Scope = { organizationId: string; actorId: string };

export class BuildingsService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  async create(scope: Scope, input: { name: string; type: BuildingType; timeZone: string }) {
    if (!isTimeZone(input.timeZone)) throw new BadRequestException("Unknown time zone");
    try {
      return await this.db.transaction(async (tx) => {
        const building = await tx.orm.public.Buildings.create({
          organizationId: scope.organizationId,
          ...input,
        });
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "building.created",
          subject: { type: "building", id: building.id },
        });
        return building;
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException("A building with this name already exists");
      throw error;
    }
  }

  list(organizationId: string) {
    return this.db.orm.public.Buildings.where({ organizationId })
      .orderBy((r) => r.name.asc())
      .all();
  }

  /** One building with its week and closed days. Never returns another Organization's building. */
  async get(organizationId: string, buildingId: string) {
    const building = await this.find(organizationId, buildingId);
    const [openingHours, closures, levels] = await Promise.all([
      this.db.orm.public.BuildingOpeningHours.where({ buildingId })
        .orderBy((r) => r.weekday.asc())
        .all(),
      this.db.orm.public.BuildingClosures.where({ buildingId })
        .orderBy((r) => r.day.asc())
        .all(),
      this.db.orm.public.Floors.where({ buildingId })
        .orderBy((r) => r.level.asc())
        .all(),
    ]);
    return {
      ...building,
      openingHours: openingHours.map((hours) => ({
        ...hours,
        opensAt: hours.opensAt,
        closesAt: hours.closesAt,
      })),
      closures: closures.map((closure) => ({ ...closure, day: closure.day })),
      floors: levels,
    };
  }

  /** Replaces the whole week. A weekday that is not listed is closed. */
  async setOpeningHours(
    scope: Scope,
    buildingId: string,
    days: { weekday: number; opensAt: string; closesAt: string }[],
  ) {
    await this.find(scope.organizationId, buildingId);
    if (new Set(days.map((d) => d.weekday)).size !== days.length) {
      throw new BadRequestException("Each weekday can appear once");
    }
    if (days.some((d) => d.opensAt >= d.closesAt)) {
      throw new BadRequestException("Opening time must be before closing time");
    }
    await this.db.transaction(async (tx) => {
      await tx.orm.public.BuildingOpeningHours.where({ buildingId }).deleteAndCount();
      if (days.length > 0) {
        await tx.orm.public.BuildingOpeningHours.createAndCount(
          days.map((d) => ({
            organizationId: scope.organizationId,
            buildingId,
            weekday: d.weekday,
            opensAt: d.opensAt,
            closesAt: d.closesAt,
          })),
        );
      }
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "building.hours_changed",
        subject: { type: "building", id: buildingId },
        metadata: { openDays: days.length },
      });
    });
    return this.get(scope.organizationId, buildingId);
  }

  async addClosure(scope: Scope, buildingId: string, input: { day: string; reason?: string }) {
    await this.find(scope.organizationId, buildingId);
    if (!isRealDay(input.day)) throw new BadRequestException("day must be a real date, YYYY-MM-DD");
    try {
      return await this.db.transaction(async (tx) => {
        const closure = await tx.orm.public.BuildingClosures.create({
          organizationId: scope.organizationId,
          buildingId,
          day: input.day,
          reason: input.reason ?? null,
        });
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "building.closure_added",
          subject: { type: "building", id: buildingId },
          metadata: { day: input.day },
        });
        return { ...closure, day: closure.day };
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException("The building is already closed that day");
      throw error;
    }
  }

  async removeClosure(scope: Scope, buildingId: string, closureId: string) {
    await this.find(scope.organizationId, buildingId);
    await this.db.transaction(async (tx) => {
      const closure = await tx.orm.public.BuildingClosures.where({
        id: closureId,
        buildingId,
      }).first();
      if (!closure) throw new NotFoundException("Closure not found");
      mustExist(await tx.orm.public.BuildingClosures.where({ id: closureId }).deleteFirst());
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "building.closure_removed",
        subject: { type: "building", id: buildingId },
        metadata: { day: closure.day },
      });
    });
  }

  async addFloor(scope: Scope, buildingId: string, input: { name: string; level: number }) {
    await this.find(scope.organizationId, buildingId);
    try {
      return await this.db.transaction(async (tx) => {
        const floor = await tx.orm.public.Floors.create({
          organizationId: scope.organizationId,
          buildingId,
          ...input,
        });
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "floor.created",
          subject: { type: "floor", id: floor.id },
          metadata: { buildingId },
        });
        return floor;
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException("The building already has a floor at that level");
      throw error;
    }
  }

  private async find(organizationId: string, buildingId: string) {
    const building = await this.db.orm.public.Buildings.where({
      id: buildingId,
      organizationId,
    }).first();
    if (!building) throw new NotFoundException("Building not found");
    return building;
  }
}
