import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { BadRequestException, ConflictException, NotFoundException } from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import { clockToDate, dateToClock, dateToDay, dayToDate } from "../db/calendar.ts";
import type { Database } from "../db/client.ts";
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
      return await this.db.$transaction(async (tx) => {
        const building = await tx.buildings.create({
          data: { organizationId: scope.organizationId, ...input },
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
    return this.db.buildings.findMany({ where: { organizationId }, orderBy: { name: "asc" } });
  }

  /** One building with its week and closed days. Never returns another Organization's building. */
  async get(organizationId: string, buildingId: string) {
    const building = await this.find(organizationId, buildingId);
    const [openingHours, closures, levels] = await Promise.all([
      this.db.buildingOpeningHours.findMany({ where: { buildingId }, orderBy: { weekday: "asc" } }),
      this.db.buildingClosures.findMany({ where: { buildingId }, orderBy: { day: "asc" } }),
      this.db.floors.findMany({ where: { buildingId }, orderBy: { level: "asc" } }),
    ]);
    return {
      ...building,
      openingHours: openingHours.map((hours) => ({
        ...hours,
        opensAt: dateToClock(hours.opensAt),
        closesAt: dateToClock(hours.closesAt),
      })),
      closures: closures.map((closure) => ({ ...closure, day: dateToDay(closure.day) })),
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
    await this.db.$transaction(async (tx) => {
      await tx.buildingOpeningHours.deleteMany({ where: { buildingId } });
      if (days.length > 0) {
        await tx.buildingOpeningHours.createMany({
          data: days.map((d) => ({
            organizationId: scope.organizationId,
            buildingId,
            weekday: d.weekday,
            opensAt: clockToDate(d.opensAt),
            closesAt: clockToDate(d.closesAt),
          })),
        });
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
      return await this.db.$transaction(async (tx) => {
        const closure = await tx.buildingClosures.create({
          data: {
            organizationId: scope.organizationId,
            buildingId,
            day: dayToDate(input.day),
            reason: input.reason ?? null,
          },
        });
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "building.closure_added",
          subject: { type: "building", id: buildingId },
          metadata: { day: input.day },
        });
        return { ...closure, day: dateToDay(closure.day) };
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException("The building is already closed that day");
      throw error;
    }
  }

  async removeClosure(scope: Scope, buildingId: string, closureId: string) {
    await this.find(scope.organizationId, buildingId);
    await this.db.$transaction(async (tx) => {
      const closure = await tx.buildingClosures.findFirst({ where: { id: closureId, buildingId } });
      if (!closure) throw new NotFoundException("Closure not found");
      await tx.buildingClosures.delete({ where: { id: closureId } });
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "building.closure_removed",
        subject: { type: "building", id: buildingId },
        metadata: { day: dateToDay(closure.day) },
      });
    });
  }

  async addFloor(scope: Scope, buildingId: string, input: { name: string; level: number }) {
    await this.find(scope.organizationId, buildingId);
    try {
      return await this.db.$transaction(async (tx) => {
        const floor = await tx.floors.create({
          data: { organizationId: scope.organizationId, buildingId, ...input },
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
    const building = await this.db.buildings.findFirst({
      where: { id: buildingId, organizationId },
    });
    if (!building) throw new NotFoundException("Building not found");
    return building;
  }
}
