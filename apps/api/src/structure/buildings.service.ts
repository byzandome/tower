import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, eq } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  type BuildingType,
  buildingClosures,
  buildingOpeningHours,
  buildings,
  floors,
} from "../db/schema/index.ts";
import { isRealDay, isTimeZone } from "./time.ts";

type Scope = { organizationId: string; actorId: string };
const UNIQUE_VIOLATION = "23505";

const isUniqueViolation = (error: unknown): boolean => {
  const cause = (error as { cause?: { code?: string }; code?: string }) ?? {};
  return (cause.cause?.code ?? cause.code) === UNIQUE_VIOLATION;
};

@Injectable()
export class BuildingsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async create(scope: Scope, input: { name: string; type: BuildingType; timeZone: string }) {
    if (!isTimeZone(input.timeZone)) throw new BadRequestException("Unknown time zone");
    try {
      return await this.db.transaction(async (tx) => {
        const [building] = await tx
          .insert(buildings)
          .values({ organizationId: scope.organizationId, ...input })
          .returning();
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "building.created",
          subject: { type: "building", id: building!.id },
        });
        return building!;
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException("A building with this name already exists");
      throw error;
    }
  }

  list(organizationId: string) {
    return this.db
      .select()
      .from(buildings)
      .where(eq(buildings.organizationId, organizationId))
      .orderBy(asc(buildings.name));
  }

  /** One building with its week and closed days. Never returns another Organization's building. */
  async get(organizationId: string, buildingId: string) {
    const building = await this.find(organizationId, buildingId);
    const [openingHours, closures, levels] = await Promise.all([
      this.db
        .select()
        .from(buildingOpeningHours)
        .where(eq(buildingOpeningHours.buildingId, buildingId))
        .orderBy(asc(buildingOpeningHours.weekday)),
      this.db
        .select()
        .from(buildingClosures)
        .where(eq(buildingClosures.buildingId, buildingId))
        .orderBy(asc(buildingClosures.day)),
      this.db
        .select()
        .from(floors)
        .where(eq(floors.buildingId, buildingId))
        .orderBy(asc(floors.level)),
    ]);
    return { ...building, openingHours, closures, floors: levels };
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
      await tx.delete(buildingOpeningHours).where(eq(buildingOpeningHours.buildingId, buildingId));
      if (days.length > 0) {
        await tx
          .insert(buildingOpeningHours)
          .values(days.map((d) => ({ organizationId: scope.organizationId, buildingId, ...d })));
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
        const [closure] = await tx
          .insert(buildingClosures)
          .values({
            organizationId: scope.organizationId,
            buildingId,
            day: input.day,
            reason: input.reason ?? null,
          })
          .returning();
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "building.closure_added",
          subject: { type: "building", id: buildingId },
          metadata: { day: input.day },
        });
        return closure!;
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
      const removed = await tx
        .delete(buildingClosures)
        .where(and(eq(buildingClosures.id, closureId), eq(buildingClosures.buildingId, buildingId)))
        .returning();
      if (removed.length === 0) throw new NotFoundException("Closure not found");
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "building.closure_removed",
        subject: { type: "building", id: buildingId },
        metadata: { day: removed[0]!.day },
      });
    });
  }

  async addFloor(scope: Scope, buildingId: string, input: { name: string; level: number }) {
    await this.find(scope.organizationId, buildingId);
    try {
      return await this.db.transaction(async (tx) => {
        const [floor] = await tx
          .insert(floors)
          .values({ organizationId: scope.organizationId, buildingId, ...input })
          .returning();
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "floor.created",
          subject: { type: "floor", id: floor!.id },
          metadata: { buildingId },
        });
        return floor!;
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException("The building already has a floor at that level");
      throw error;
    }
  }

  private async find(organizationId: string, buildingId: string) {
    const [building] = await this.db
      .select()
      .from(buildings)
      .where(and(eq(buildings.id, buildingId), eq(buildings.organizationId, organizationId)));
    if (!building) throw new NotFoundException("Building not found");
    return building;
  }
}
