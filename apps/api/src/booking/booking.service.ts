import { and } from "@prisma/orm-postgres/orm-client";
import { inject } from "@needle-di/core";
import { DB, ENV } from "../di.ts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import { assertCustomFields } from "../catalog/custom-fields.ts";
import { CreditsService } from "../credits/credits.service.ts";
import type { Env } from "../config/env.ts";
import { type Database, json } from "../db/client.ts";
import { isExclusionViolation, isUniqueViolation } from "../db/errors.ts";
import { EARLY_ENTRY_MS, PASS_TTL_MS, signAccessPass, verifyAccessPass } from "./access-pass.ts";
import { localParts } from "./local-time.ts";

const MINUTE = 60_000;

export interface BookInput {
  resourceId: string;
  clientAccountId: string;
  startsAt: Date;
  endsAt: Date;
  seats: number;
  fields: Record<string, unknown>;
}

export class BookingService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly env: Env = inject(ENV),
    private readonly audit: AuditService = inject(AuditService),
    private readonly credits: CreditsService = inject(CreditsService),
  ) {}

  async book(organizationId: string, personId: string, input: BookInput, now = new Date()) {
    const resource = await this.db.orm.public.Resources.where({
      id: input.resourceId,
      organizationId,
    })
      .include("service", (r) => r.include("building", (r) => r.select("timeZone")))
      .first();
    if (!resource) throw new NotFoundException("Resource not found");
    const service = resource.service!;
    const timeZone = service.building!.timeZone;
    if (!service.reservable || !service.active || !resource.active)
      throw new BadRequestException("This resource cannot be booked");

    await this.assertMember(organizationId, input.clientAccountId, personId);
    const serves = await this.db.orm.public.ClientAccountBuildings.where({
      clientAccountId: input.clientAccountId,
      buildingId: service.buildingId,
    })
      .select("buildingId")
      .first();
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
    await assertCustomFields(this.db, service.id, input.fields);

    const blockedUntil = new Date(input.endsAt.getTime() + service.bufferMinutes! * MINUTE);
    const exclusive = resource.capacity === 1;
    const creditsCost = slots * service.creditsPerSlot!;

    try {
      return await this.db.transaction(async (tx) => {
        // Wallet first, then the Resource and the time slot: one order for every booking.
        if (creditsCost > 0)
          await this.credits.lock(tx, organizationId, input.clientAccountId, now);
        if (!exclusive) {
          // Serialise bookings of one shared Resource so the seat count cannot race.
          await tx.orm.public.Resources.where({ id: resource.id }).select("id").forUpdate().first();
          const { taken } = await tx.orm.public.Reservations.where({
            resourceId: resource.id,
            status: "confirmed",
          })
            .where((r) => and(r.startsAt.lt(blockedUntil), r.blockedUntil.gt(input.startsAt)))
            .aggregate((agg) => ({ taken: agg.sum("seats") }));
          if ((taken ?? 0) + input.seats > resource.capacity)
            throw new ConflictException("Not enough seats left in that time slot");
        }
        const created = await tx.orm.public.Reservations.create({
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
          fields: json(input.fields),
        });
        await this.credits.charge(
          tx,
          {
            organizationId,
            clientAccountId: input.clientAccountId,
            personId,
            reservationId: created.id,
            amount: creditsCost,
          },
          now,
        );
        await this.audit.record(tx, {
          organizationId,
          actor: { kind: "person", personId },
          action: "reservation.created",
          subject: { type: "reservation", id: created.id },
          metadata: { resourceId: resource.id, creditsCost },
        });
        return created;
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
    const tiers = await this.db.orm.public.CancellationTiers.where({
      serviceId: reservation.serviceId,
    }).all();
    const tier = tiers
      .filter((t) => t.hoursBefore <= hoursAhead)
      .sort((a, b) => b.hoursBefore - a.hoursBefore)[0];
    const refund = Math.floor((reservation.creditsCost * (tier?.refundPercent ?? 0)) / 100);

    return this.db.transaction(async (tx) => {
      // The conditional update makes a double cancel impossible under concurrency.
      const claimed = await tx.orm.public.Reservations.where({
        id: reservationId,
        status: "confirmed",
      }).updateAndCount({ status: "cancelled", cancelledAt: now, creditsRefunded: refund });
      if (claimed === 0) throw new ConflictException("Already cancelled");
      const cancelled = await tx.orm.public.Reservations.whereUnique({
        id: reservationId,
      }).firstOrThrow();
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
    return this.db.orm.public.Reservations.where({ personId })
      .orderBy((r) => r.startsAt.asc())
      .all();
  }

  list(organizationId: string, range: { from?: Date; to?: Date; serviceId?: string }) {
    return this.db.orm.public.Reservations.where({ organizationId })
      .with((q) => range.from && q.where((r) => r.endsAt.gte(range.from!)))
      .with((q) => range.to && q.where((r) => r.startsAt.lte(range.to!)))
      .with((q) => range.serviceId && q.where({ serviceId: range.serviceId }))
      .orderBy((r) => r.startsAt.asc())
      .all();
  }

  /** Busy intervals only, with no names: what a Member needs to pick a free slot. */
  async busy(organizationId: string, personId: string, resourceId: string, from: Date, to: Date) {
    if (!(await this.isRelated(organizationId, personId))) throw new ForbiddenException();
    return this.db.orm.public.Reservations.where({
      organizationId,
      resourceId,
      status: "confirmed",
    })
      .where((r) => r.startsAt.lt(to))
      .where((r) => r.blockedUntil.gt(from))
      .select("startsAt", "endsAt", "blockedUntil", "seats")
      .orderBy((r) => r.startsAt.asc())
      .all();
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
      code: signAccessPass(this.env.accessPassSecret, reservation.id, organizationId, expiresAt),
      expiresAt: new Date(expiresAt),
    };
  }

  /** Reception scans a code. Checks signature, expiry, status and the admission window; records check-in. */
  async validatePass(organizationId: string, actorId: string, code: string, now = new Date()) {
    const claims = verifyAccessPass(this.env.accessPassSecret, code, now.getTime());
    if (!claims || claims.organizationId !== organizationId)
      throw new BadRequestException("Invalid or expired access pass");
    const reservation = await this.find(organizationId, claims.reservationId);
    if (reservation.status !== "confirmed")
      throw new ConflictException("The reservation is cancelled");
    if (now.getTime() < reservation.startsAt.getTime() - EARLY_ENTRY_MS)
      throw new ConflictException("Too early for this reservation");
    if (now >= reservation.endsAt) throw new ConflictException("The reservation already ended");

    const detail = await this.db.orm.public.Reservations.whereUnique({ id: reservation.id })
      .include("person", (r) => r.select("name"))
      .include("resource", (r) => r.select("name"))
      .include("service", (r) => r.select("name"))
      .firstOrThrow();

    const alreadyCheckedIn = reservation.checkedInAt !== null;
    if (!alreadyCheckedIn) {
      await this.db.transaction(async (tx) => {
        const marked = await tx.orm.public.Reservations.where({
          id: reservation.id,
          checkedInAt: null,
        }).updateAndCount({ checkedInAt: now });
        if (marked === 0) return;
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
      member: detail.person!.name,
      service: detail.service!.name,
      resource: detail.resource!.name,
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
    const closure = await this.db.orm.public.BuildingClosures.where({
      buildingId,
      day: from.day,
    })
      .select("id")
      .first();
    if (closure) throw new BadRequestException("The building is closed that day");
    const hours = await this.db.orm.public.BuildingOpeningHours.where({
      buildingId,
      weekday: from.weekday,
    }).first();
    const endTime = to.time === "00:00" ? "24:00" : to.time;
    if (!hours || from.time < hours.opensAt.slice(0, 5) || endTime > hours.closesAt.slice(0, 5))
      throw new BadRequestException("The building is closed at that time");
  }

  private async assertMember(organizationId: string, clientAccountId: string, personId: string) {
    const member = await this.db.orm.public.ClientAccountMembers.where({
      organizationId,
      clientAccountId,
      personId,
    })
      .select("id")
      .first();
    if (!member) throw new ForbiddenException("You are not a member of that account");
  }

  private async isOwner(clientAccountId: string, personId: string) {
    const owner = await this.db.orm.public.ClientAccountMembers.where({
      clientAccountId,
      personId,
      role: "owner",
    })
      .select("id")
      .first();
    return Boolean(owner);
  }

  private async hasPermission(organizationId: string, personId: string, permission: string) {
    const row = await this.db.orm.public.Memberships.where({ organizationId, personId })
      .include("role", (r) => r.select("permissions"))
      .first();
    return Boolean(row?.role!.permissions.includes(permission));
  }

  private async isRelated(organizationId: string, personId: string) {
    const staff = await this.db.orm.public.Memberships.where({ organizationId, personId })
      .select("id")
      .first();
    if (staff) return true;
    const member = await this.db.orm.public.ClientAccountMembers.where({ organizationId, personId })
      .select("id")
      .first();
    return Boolean(member);
  }

  private async find(organizationId: string, reservationId: string) {
    const reservation = await this.db.orm.public.Reservations.where({
      id: reservationId,
      organizationId,
    }).first();
    if (!reservation) throw new NotFoundException("Reservation not found");
    return reservation;
  }
}
