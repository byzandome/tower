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
import type { Env } from "../config/env.ts";
import { type Database, json } from "../db/client.ts";
import { isExclusionViolation, isUniqueViolation } from "../db/errors.ts";
import { EARLY_ENTRY_MS, PASS_TTL_MS, signAccessPass, verifyAccessPass } from "./access-pass.ts";
import { instantAt, localParts } from "./local-time.ts";
import { bookableRange, type SlotRules, startsOf } from "./slots.ts";

const MINUTE = 60_000;

/** The booking rules of a Service, which are all there when it is reservable. */
const rulesOf = (service: { [Rule in keyof SlotRules]: number | null }): SlotRules => ({
  slotMinutes: service.slotMinutes!,
  minSlots: service.minSlots!,
  maxSlots: service.maxSlots!,
  advanceDays: service.advanceDays!,
  leadMinutes: service.leadMinutes!,
  bufferMinutes: service.bufferMinutes!,
});

/** What cancelling at `now` gives back, by the tiers of the Service. */
function refundOf(
  reservation: { startsAt: Date; costCents: number },
  tiers: { hoursBefore: number; refundPercent: number }[],
  now: Date,
) {
  const hoursAhead = (reservation.startsAt.getTime() - now.getTime()) / 3_600_000;
  const tier = tiers
    .filter((t) => t.hoursBefore <= hoursAhead)
    .sort((a, b) => b.hoursBefore - a.hoursBefore)[0];
  return Math.floor((reservation.costCents * (tier?.refundPercent ?? 0)) / 100);
}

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
    const costCents = slots * service.pricePerSlotCents!;

    try {
      return await this.db.transaction(async (tx) => {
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
          costCents,
          fields: json(input.fields),
        });
        await this.audit.record(tx, {
          organizationId,
          actor: { kind: "person", personId },
          action: "reservation.created",
          subject: { type: "reservation", id: created.id },
          metadata: { resourceId: resource.id, costCents },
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

    const tiers = await this.db.orm.public.CancellationTiers.where({
      serviceId: reservation.serviceId,
    }).all();
    const refund = refundOf(reservation, tiers, now);

    return this.db.transaction(async (tx) => {
      // The conditional update makes a double cancel impossible under concurrency.
      const claimed = await tx.orm.public.Reservations.where({
        id: reservationId,
        status: "confirmed",
      }).updateAndCount({ status: "cancelled", cancelledAt: now, refundedCents: refund });
      if (claimed === 0) throw new ConflictException("Already cancelled");
      const cancelled = await tx.orm.public.Reservations.whereUnique({
        id: reservationId,
      }).firstOrThrow();
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "reservation.cancelled",
        subject: { type: "reservation", id: reservationId },
        metadata: { refundedCents: refund },
      });
      return cancelled;
    });
  }

  /** The person's Reservations. Those they can still cancel say what cancelling now gives back. */
  async mine(personId: string, now = new Date()) {
    const rows = await this.db.orm.public.Reservations.where({ personId })
      .include("service", (r) =>
        r
          .select("id", "name")
          .include("building", (r) => r.select("id", "name", "timeZone"))
          .include("cancellationTiers", (r) => r.select("hoursBefore", "refundPercent")),
      )
      .include("resource", (r) => r.select("id", "name"))
      .include("clientAccount", (r) => r.select("id", "name"))
      .orderBy((r) => r.startsAt.asc())
      .all();
    return rows.map(({ service, ...reservation }) => {
      const { cancellationTiers, ...rest } = service!;
      const cancellable = reservation.status === "confirmed" && reservation.startsAt > now;
      return {
        ...reservation,
        service: rest,
        cancellable,
        refundCents: cancellable ? refundOf(reservation, cancellationTiers, now) : null,
      };
    });
  }

  // ---- What there is to reserve -----------------------------------------------------------

  /** The Services the person can reserve, each with the Client Accounts they can do it for. */
  async reservable(personId: string) {
    const memberships = await this.db.orm.public.ClientAccountMembers.where({ personId })
      .include("clientAccount", (r) =>
        r.select("id", "name").include("clientAccountBuildings", (r) => r.select("buildingId")),
      )
      .all();
    const accounts = memberships.map((m) => m.clientAccount!);
    const buildingIds = [
      ...new Set(accounts.flatMap((a) => a.clientAccountBuildings.map((b) => b.buildingId))),
    ];
    if (buildingIds.length === 0) return [];
    const services = await this.db.orm.public.Services.where({ reservable: true, active: true })
      .where((r) => r.buildingId.in(buildingIds))
      .include("building", (r) => r.select("id", "name", "timeZone"))
      .include("resources", (r) =>
        r
          .where({ active: true })
          .select("id", "name", "capacity")
          .orderBy((r) => r.name.asc()),
      )
      .include("cancellationTiers", (r) =>
        r.select("hoursBefore", "refundPercent").orderBy((r) => r.hoursBefore.desc()),
      )
      .include("serviceCustomFields", (r) =>
        r.select("key", "label", "type", "required", "options").orderBy((r) => r.position.asc()),
      )
      .orderBy((r) => r.name.asc())
      .all();
    return services
      .filter((service) => service.resources.length > 0)
      .map((service) => ({
        id: service.id,
        organizationId: service.organizationId,
        name: service.name,
        description: service.description,
        building: service.building!,
        booking: { ...rulesOf(service), pricePerSlotCents: service.pricePerSlotCents! },
        resources: service.resources,
        cancellationPolicy: service.cancellationTiers,
        customFields: service.serviceCustomFields,
        clientAccounts: accounts
          .filter((a) => a.clientAccountBuildings.some((b) => b.buildingId === service.buildingId))
          .map(({ id, name }) => ({ id, name })),
      }));
  }

  /**
   * The free times of a Service on one day of its Building. Only a picture of this moment: `book`
   * checks everything again.
   */
  async availability(
    organizationId: string,
    personId: string,
    serviceId: string,
    day: string,
    now = new Date(),
  ) {
    const service = await this.db.orm.public.Services.where({
      id: serviceId,
      organizationId,
      reservable: true,
      active: true,
    })
      .include("building", (r) => r.select("timeZone"))
      .include("resources", (r) =>
        r
          .where({ active: true })
          .select("id", "name", "capacity")
          .orderBy((r) => r.name.asc()),
      )
      .first();
    // The same answer for a Service that is not there and one that is not for them.
    if (!service || !(await this.canReserveIn(personId, service.buildingId)))
      throw new ForbiddenException();
    const { timeZone } = service.building!;
    const rules = rulesOf(service);
    const { first, last } = bookableRange(rules, now);
    const range = {
      day,
      timeZone,
      firstDay: localParts(timeZone, first).day,
      lastDay: localParts(timeZone, last).day,
    };

    const open = await this.openingOf(service.buildingId, day);
    if (!open) return { ...range, open: null, resources: [] };
    const from = instantAt(timeZone, day, open.opensAt);
    const to = instantAt(timeZone, day, open.closesAt);
    const ids = service.resources.map(({ id }) => id);
    const reach = new Date(to.getTime() + rules.bufferMinutes * MINUTE);
    const taken = await this.db.orm.public.Reservations.where({ status: "confirmed" })
      .where((r) => r.resourceId.in(ids))
      .where((r) => and(r.startsAt.lt(reach), r.blockedUntil.gt(from)))
      .select("resourceId", "startsAt", "blockedUntil", "seats")
      .all();
    return {
      ...range,
      open,
      resources: service.resources.map((resource) => ({
        ...resource,
        starts: startsOf(
          rules,
          resource.capacity,
          { from, to },
          taken.filter((r) => r.resourceId === resource.id),
          now,
        ),
      })),
    };
  }

  /** One Reservation for Staff, with what was asked when reserving. */
  async get(organizationId: string, reservationId: string, now = new Date()) {
    const found = await this.db.orm.public.Reservations.where({ id: reservationId, organizationId })
      .include("service", (r) =>
        r
          .select("id", "name")
          .include("building", (r) => r.select("id", "name", "timeZone"))
          .include("cancellationTiers", (r) => r.select("hoursBefore", "refundPercent"))
          .include("serviceCustomFields", (r) =>
            r.select("key", "label").orderBy((r) => r.position.asc()),
          ),
      )
      .include("resource", (r) => r.select("id", "name"))
      .include("clientAccount", (r) => r.select("id", "name"))
      .include("person", (r) => r.select("id", "name", "email"))
      .first();
    if (!found) throw new NotFoundException("Reservation not found");
    const { service, ...reservation } = found;
    const { cancellationTiers, serviceCustomFields, ...rest } = service!;
    const cancellable = reservation.status === "confirmed" && reservation.startsAt > now;
    return {
      ...reservation,
      service: { ...rest, customFields: serviceCustomFields },
      cancellable,
      refundCents: cancellable ? refundOf(reservation, cancellationTiers, now) : null,
    };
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
    const hours = await this.openingOf(buildingId, from.day);
    if (!hours) throw new BadRequestException("The building is closed that day");
    const endTime = to.time === "00:00" ? "24:00" : to.time;
    if (from.time < hours.opensAt || endTime > hours.closesAt)
      throw new BadRequestException("The building is closed at that time");
  }

  /** When a Building opens and closes on a day of its calendar, as HH:MM; null if it does not. */
  private async openingOf(buildingId: string, day: string) {
    const closure = await this.db.orm.public.BuildingClosures.where({ buildingId, day })
      .select("id")
      .first();
    if (closure) return null;
    const hours = await this.db.orm.public.BuildingOpeningHours.where({
      buildingId,
      weekday: new Date(`${day}T00:00:00Z`).getUTCDay(),
    }).first();
    return hours && { opensAt: hours.opensAt.slice(0, 5), closesAt: hours.closesAt.slice(0, 5) };
  }

  private async canReserveIn(personId: string, buildingId: string) {
    const link = await this.db.orm.public.ClientAccountBuildings.where({ buildingId })
      .where((r) => r.clientAccount.some((a) => a.clientAccountMembers.some({ personId })))
      .select("buildingId")
      .first();
    return Boolean(link);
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
