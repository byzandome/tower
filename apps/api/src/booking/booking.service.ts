import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, eq, gt, gte, lt, lte, sql } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import { CreditsService } from "../credits/credits.service.ts";
import type { Env } from "../config/env.ts";
import { DB, ENV } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import { isUniqueViolation } from "../db/errors.ts";
import {
  buildingClosures,
  buildingOpeningHours,
  buildings,
  cancellationTiers,
  clientAccountBuildings,
  clientAccountMembers,
  memberships,
  people,
  reservations,
  resources,
  roles,
  serviceCustomFields,
  services,
} from "../db/schema/index.ts";
import { EARLY_ENTRY_MS, PASS_TTL_MS, signAccessPass, verifyAccessPass } from "./access-pass.ts";
import { localParts } from "./local-time.ts";

const MINUTE = 60_000;
/** PostgreSQL's code for a violated EXCLUDE constraint. */
const EXCLUSION_VIOLATION = "23P01";
const isExclusionViolation = (error: unknown) => {
  const cause = (error as { cause?: { code?: string }; code?: string }) ?? {};
  return (cause.cause?.code ?? cause.code) === EXCLUSION_VIOLATION;
};

export interface BookInput {
  resourceId: string;
  clientAccountId: string;
  startsAt: Date;
  endsAt: Date;
  seats: number;
  fields: Record<string, unknown>;
}

@Injectable()
export class BookingService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
    private readonly credits: CreditsService,
  ) {}

  async book(organizationId: string, personId: string, input: BookInput, now = new Date()) {
    const [row] = await this.db
      .select({ resource: resources, service: services, timeZone: buildings.timeZone })
      .from(resources)
      .innerJoin(services, eq(services.id, resources.serviceId))
      .innerJoin(buildings, eq(buildings.id, services.buildingId))
      .where(and(eq(resources.id, input.resourceId), eq(resources.organizationId, organizationId)));
    if (!row) throw new NotFoundException("Resource not found");
    const { resource, service, timeZone } = row;
    if (!service.reservable || !service.active || !resource.active)
      throw new BadRequestException("This resource cannot be booked");

    await this.assertMember(organizationId, input.clientAccountId, personId);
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

    const minutes = (input.endsAt.getTime() - input.startsAt.getTime()) / MINUTE;
    const slotMinutes = service.slotMinutes!;
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes % slotMinutes !== 0)
      throw new BadRequestException(`Duration must be a multiple of ${slotMinutes} minutes`);
    const slots = minutes / slotMinutes;
    if (slots < service.minSlots! || slots > service.maxSlots!)
      throw new BadRequestException(
        `Book between ${service.minSlots} and ${service.maxSlots} slots`,
      );
    if (input.seats > resource.capacity)
      throw new BadRequestException("More seats than the resource has");
    if (resource.capacity === 1 && input.seats !== 1)
      throw new BadRequestException("An exclusive resource has a single seat");

    const lead = now.getTime() + service.leadMinutes! * MINUTE;
    if (input.startsAt.getTime() < lead)
      throw new BadRequestException(`Book at least ${service.leadMinutes} minutes ahead`);
    if (input.startsAt.getTime() > now.getTime() + service.advanceDays! * 86_400_000)
      throw new BadRequestException(`Book at most ${service.advanceDays} days ahead`);

    await this.assertBuildingOpen(service.buildingId, timeZone, input.startsAt, input.endsAt);
    await this.assertFields(service.id, input.fields);

    const blockedUntil = new Date(input.endsAt.getTime() + service.bufferMinutes! * MINUTE);
    const exclusive = resource.capacity === 1;
    const creditsCost = slots * service.creditsPerSlot!;

    try {
      return await this.db.transaction(async (tx) => {
        if (!exclusive) {
          // Serialise bookings of one shared Resource so the seat count cannot race.
          await tx.execute(
            sql`select 1 from ${resources} where ${resources.id} = ${resource.id} for update`,
          );
          const [{ taken } = { taken: 0 }] = await tx
            .select({ taken: sql<number>`coalesce(sum(${reservations.seats}), 0)::int` })
            .from(reservations)
            .where(
              and(
                eq(reservations.resourceId, resource.id),
                eq(reservations.status, "confirmed"),
                lt(reservations.startsAt, blockedUntil),
                gt(reservations.blockedUntil, input.startsAt),
              ),
            );
          if (taken + input.seats > resource.capacity)
            throw new ConflictException("Not enough seats left in that time slot");
        }
        const [created] = await tx
          .insert(reservations)
          .values({
            organizationId,
            serviceId: service.id,
            resourceId: resource.id,
            clientAccountId: input.clientAccountId,
            personId,
            startsAt: input.startsAt,
            endsAt: input.endsAt,
            blockedUntil,
            seats: input.seats,
            exclusive,
            creditsCost,
            fields: input.fields,
          })
          .returning();
        await this.credits.charge(
          tx,
          {
            organizationId,
            clientAccountId: input.clientAccountId,
            personId,
            reservationId: created!.id,
            amount: creditsCost,
          },
          now,
        );
        await this.audit.record(tx, {
          organizationId,
          actor: { kind: "person", personId },
          action: "reservation.created",
          subject: { type: "reservation", id: created!.id },
          metadata: { resourceId: resource.id, creditsCost },
        });
        return created!;
      });
    } catch (error) {
      if (isExclusionViolation(error))
        throw new ConflictException("That time slot is already taken");
      if (isUniqueViolation(error)) throw new ConflictException("That time slot is already taken");
      throw error;
    }
  }

  /** Cancels and works out the refund from the Service's tiers. Members cancel their own; staff any. */
  async cancel(organizationId: string, actorId: string, reservationId: string, now = new Date()) {
    const reservation = await this.find(organizationId, reservationId);
    const staff = await this.hasPermission(organizationId, actorId, "reservations.manage");
    if (
      reservation.personId !== actorId &&
      !staff &&
      !(await this.isOwner(reservation.clientAccountId, actorId))
    )
      throw new ForbiddenException();
    if (reservation.status === "cancelled") throw new ConflictException("Already cancelled");
    if (reservation.startsAt <= now) throw new ConflictException("The reservation already started");

    const hoursAhead = (reservation.startsAt.getTime() - now.getTime()) / 3_600_000;
    const tiers = await this.db
      .select()
      .from(cancellationTiers)
      .where(eq(cancellationTiers.serviceId, reservation.serviceId));
    const tier = tiers
      .filter((t) => t.hoursBefore <= hoursAhead)
      .sort((a, b) => b.hoursBefore - a.hoursBefore)[0];
    const refund = Math.floor((reservation.creditsCost * (tier?.refundPercent ?? 0)) / 100);

    return this.db.transaction(async (tx) => {
      // The conditional update makes a double cancel impossible under concurrency.
      const [cancelled] = await tx
        .update(reservations)
        .set({ status: "cancelled", cancelledAt: now, creditsRefunded: refund })
        .where(and(eq(reservations.id, reservationId), eq(reservations.status, "confirmed")))
        .returning();
      if (!cancelled) throw new ConflictException("Already cancelled");
      await this.credits.refund(
        tx,
        {
          organizationId,
          clientAccountId: cancelled.clientAccountId,
          personId: cancelled.personId,
          reservationId,
          amount: refund,
        },
        now,
      );
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "reservation.cancelled",
        subject: { type: "reservation", id: reservationId },
        metadata: { creditsRefunded: refund },
      });
      return cancelled;
    });
  }

  mine(personId: string) {
    return this.db
      .select()
      .from(reservations)
      .where(eq(reservations.personId, personId))
      .orderBy(asc(reservations.startsAt));
  }

  list(organizationId: string, range: { from?: Date; to?: Date; serviceId?: string }) {
    return this.db
      .select()
      .from(reservations)
      .where(
        and(
          eq(reservations.organizationId, organizationId),
          range.from ? gte(reservations.endsAt, range.from) : undefined,
          range.to ? lte(reservations.startsAt, range.to) : undefined,
          range.serviceId ? eq(reservations.serviceId, range.serviceId) : undefined,
        ),
      )
      .orderBy(asc(reservations.startsAt));
  }

  /** Busy intervals only, with no names: what a Member needs to pick a free slot. */
  async busy(organizationId: string, personId: string, resourceId: string, from: Date, to: Date) {
    if (!(await this.isRelated(organizationId, personId))) throw new ForbiddenException();
    return this.db
      .select({
        startsAt: reservations.startsAt,
        endsAt: reservations.endsAt,
        blockedUntil: reservations.blockedUntil,
        seats: reservations.seats,
      })
      .from(reservations)
      .where(
        and(
          eq(reservations.organizationId, organizationId),
          eq(reservations.resourceId, resourceId),
          eq(reservations.status, "confirmed"),
          lt(reservations.startsAt, to),
          gt(reservations.blockedUntil, from),
        ),
      )
      .orderBy(asc(reservations.startsAt));
  }

  // ---- Access Pass ----------------------------------------------------------------------

  /** A fresh code for the Member's own confirmed Reservation, valid only around its time slot. */
  async issuePass(
    organizationId: string,
    personId: string,
    reservationId: string,
    now = new Date(),
  ) {
    const reservation = await this.find(organizationId, reservationId);
    if (reservation.personId !== personId) throw new ForbiddenException();
    if (reservation.status !== "confirmed")
      throw new ConflictException("The reservation is cancelled");
    if (reservation.endsAt <= now) throw new ConflictException("The reservation already ended");
    const expiresAt = Math.min(now.getTime() + PASS_TTL_MS, reservation.endsAt.getTime());
    return {
      code: signAccessPass(this.env.authSecret, reservation.id, organizationId, expiresAt),
      expiresAt: new Date(expiresAt),
    };
  }

  /** Reception scans a code. Checks signature, expiry, status and the admission window; records check-in. */
  async validatePass(organizationId: string, actorId: string, code: string, now = new Date()) {
    const claims = verifyAccessPass(this.env.authSecret, code, now.getTime());
    if (!claims || claims.organizationId !== organizationId)
      throw new BadRequestException("Invalid or expired access pass");
    const reservation = await this.find(organizationId, claims.reservationId);
    if (reservation.status !== "confirmed")
      throw new ConflictException("The reservation is cancelled");
    if (now.getTime() < reservation.startsAt.getTime() - EARLY_ENTRY_MS)
      throw new ConflictException("Too early for this reservation");
    if (now >= reservation.endsAt) throw new ConflictException("The reservation already ended");

    const [detail] = await this.db
      .select({ name: people.name, resource: resources.name, service: services.name })
      .from(reservations)
      .innerJoin(people, eq(people.id, reservations.personId))
      .innerJoin(resources, eq(resources.id, reservations.resourceId))
      .innerJoin(services, eq(services.id, reservations.serviceId))
      .where(eq(reservations.id, reservation.id));

    const alreadyCheckedIn = reservation.checkedInAt !== null;
    if (!alreadyCheckedIn) {
      await this.db.transaction(async (tx) => {
        const [marked] = await tx
          .update(reservations)
          .set({ checkedInAt: now })
          .where(and(eq(reservations.id, reservation.id), sql`${reservations.checkedInAt} is null`))
          .returning({ id: reservations.id });
        if (!marked) return;
        await this.audit.record(tx, {
          organizationId,
          actor: { kind: "person", personId: actorId },
          action: "reservation.checked_in",
          subject: { type: "reservation", id: reservation.id },
        });
      });
    }
    return {
      reservationId: reservation.id,
      member: detail!.name,
      service: detail!.service,
      resource: detail!.resource,
      startsAt: reservation.startsAt,
      endsAt: reservation.endsAt,
      seats: reservation.seats,
      alreadyCheckedIn,
    };
  }

  // ---- Helpers --------------------------------------------------------------------------

  private async assertBuildingOpen(buildingId: string, timeZone: string, start: Date, end: Date) {
    const from = localParts(timeZone, start);
    const to = localParts(timeZone, end);
    // A Reservation ending exactly at local midnight counts as ending on the previous day.
    const endDay =
      to.time === "00:00" ? localParts(timeZone, new Date(end.getTime() - MINUTE)).day : to.day;
    if (from.day !== endDay) throw new BadRequestException("A reservation must fit within one day");
    const [closure] = await this.db
      .select({ id: buildingClosures.id })
      .from(buildingClosures)
      .where(and(eq(buildingClosures.buildingId, buildingId), eq(buildingClosures.day, from.day)));
    if (closure) throw new BadRequestException("The building is closed that day");
    const [hours] = await this.db
      .select()
      .from(buildingOpeningHours)
      .where(
        and(
          eq(buildingOpeningHours.buildingId, buildingId),
          eq(buildingOpeningHours.weekday, from.weekday),
        ),
      );
    const closesAt = hours?.closesAt.slice(0, 5);
    const endTime = to.time === "00:00" ? "24:00" : to.time;
    if (!hours || from.time < hours.opensAt.slice(0, 5) || endTime > closesAt!)
      throw new BadRequestException("The building is closed at that time");
  }

  private async assertFields(serviceId: string, values: Record<string, unknown>) {
    const defined = await this.db
      .select()
      .from(serviceCustomFields)
      .where(eq(serviceCustomFields.serviceId, serviceId));
    const known = new Set(defined.map((f) => f.key));
    const unknown = Object.keys(values).filter((k) => !known.has(k));
    if (unknown.length > 0) throw new BadRequestException(`Unknown fields: ${unknown.join(", ")}`);
    for (const field of defined) {
      const value = values[field.key];
      if (value === undefined || value === null || value === "") {
        if (field.required) throw new BadRequestException(`${field.label} is required`);
        continue;
      }
      const ok =
        (field.type === "text" && typeof value === "string") ||
        (field.type === "number" && typeof value === "number" && Number.isFinite(value)) ||
        (field.type === "boolean" && typeof value === "boolean") ||
        (field.type === "select" && typeof value === "string" && field.options?.includes(value));
      if (!ok) throw new BadRequestException(`${field.label} is not valid`);
    }
  }

  private async assertMember(organizationId: string, clientAccountId: string, personId: string) {
    const [member] = await this.db
      .select({ id: clientAccountMembers.id })
      .from(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.organizationId, organizationId),
          eq(clientAccountMembers.clientAccountId, clientAccountId),
          eq(clientAccountMembers.personId, personId),
        ),
      );
    if (!member) throw new ForbiddenException("You are not a member of that account");
  }

  private async isOwner(clientAccountId: string, personId: string) {
    const [owner] = await this.db
      .select({ id: clientAccountMembers.id })
      .from(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.clientAccountId, clientAccountId),
          eq(clientAccountMembers.personId, personId),
          eq(clientAccountMembers.role, "owner"),
        ),
      );
    return Boolean(owner);
  }

  private async hasPermission(organizationId: string, personId: string, permission: string) {
    const [row] = await this.db
      .select({ permissions: roles.permissions })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(
        and(eq(memberships.organizationId, organizationId), eq(memberships.personId, personId)),
      );
    return Boolean(row?.permissions.includes(permission));
  }

  private async isRelated(organizationId: string, personId: string) {
    const [staff] = await this.db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(eq(memberships.organizationId, organizationId), eq(memberships.personId, personId)),
      );
    if (staff) return true;
    const [member] = await this.db
      .select({ id: clientAccountMembers.id })
      .from(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.organizationId, organizationId),
          eq(clientAccountMembers.personId, personId),
        ),
      );
    return Boolean(member);
  }

  private async find(organizationId: string, reservationId: string) {
    const [reservation] = await this.db
      .select()
      .from(reservations)
      .where(
        and(eq(reservations.id, reservationId), eq(reservations.organizationId, organizationId)),
      );
    if (!reservation) throw new NotFoundException("Reservation not found");
    return reservation;
  }
}
