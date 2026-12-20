import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  auditRecords,
  buildingClosures,
  buildingOpeningHours,
  clientAccounts,
  ledgerEntries,
  people,
  requestItems,
  reservations,
  resources,
  serviceRequests,
  services,
  wallets,
} from "../db/schema/index.ts";
import { type Cell, toCsv } from "./csv.ts";

const DAY = 86_400_000;
const ROW_LIMIT = 50_000;

export interface Range {
  from: Date;
  to: Date;
}

const minutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h! * 60 + m!;
};

@Injectable()
export class ReportsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** `from` is included and `to` is not. Reports cover at most a year, the dashboard a quarter. */
  checkRange(range: Range, maxDays: number) {
    if (!(range.from < range.to)) throw new BadRequestException("`from` must be before `to`");
    if ((range.to.getTime() - range.from.getTime()) / DAY > maxDays)
      throw new BadRequestException(`Ask for at most ${maxDays} days at a time`);
  }

  // ---- Dashboard -----------------------------------------------------------------------

  async dashboard(organizationId: string, range: Range) {
    this.checkRange(range, 93);
    const inRange = (column: Parameters<typeof gte>[0]) =>
      and(gte(column, range.from), lt(column, range.to));

    const booked = await this.db
      .select({
        serviceId: reservations.serviceId,
        name: services.name,
        buildingId: services.buildingId,
        confirmed: sql<number>`count(*) filter (where ${reservations.status} = 'confirmed')::int`,
        cancelled: sql<number>`count(*) filter (where ${reservations.status} = 'cancelled')::int`,
        minutes: sql<number>`coalesce(sum(extract(epoch from ${reservations.endsAt} - ${reservations.startsAt}) / 60) filter (where ${reservations.status} = 'confirmed'), 0)::int`,
        exclusiveMinutes: sql<number>`coalesce(sum(extract(epoch from ${reservations.endsAt} - ${reservations.startsAt}) / 60) filter (where ${reservations.status} = 'confirmed' and ${reservations.exclusive}), 0)::int`,
      })
      .from(reservations)
      .innerJoin(services, eq(services.id, reservations.serviceId))
      .where(and(eq(reservations.organizationId, organizationId), inRange(reservations.startsAt)))
      .groupBy(reservations.serviceId, services.name, services.buildingId);

    const occupancy = await this.occupancy(organizationId, range, booked);

    const ledger = await this.db
      .select({
        kind: ledgerEntries.kind,
        total: sql<number>`coalesce(sum(${ledgerEntries.amount}), 0)::int`,
      })
      .from(ledgerEntries)
      .where(
        and(eq(ledgerEntries.organizationId, organizationId), inRange(ledgerEntries.createdAt)),
      )
      .groupBy(ledgerEntries.kind);
    const total = (...kinds: string[]) =>
      ledger.filter((l) => kinds.includes(l.kind)).reduce((sum, l) => sum + l.total, 0);

    const asked = await this.db
      .select({
        serviceId: serviceRequests.serviceId,
        name: services.name,
        open: sql<number>`count(*) filter (where ${serviceRequests.status} = 'open')::int`,
        delivered: sql<number>`count(*) filter (where ${serviceRequests.status} = 'delivered')::int`,
        cancelled: sql<number>`count(*) filter (where ${serviceRequests.status} = 'cancelled')::int`,
      })
      .from(serviceRequests)
      .innerJoin(services, eq(services.id, serviceRequests.serviceId))
      .where(
        and(eq(serviceRequests.organizationId, organizationId), inRange(serviceRequests.createdAt)),
      )
      .groupBy(serviceRequests.serviceId, services.name);

    const sum = <T>(rows: T[], pick: (row: T) => number) =>
      rows.reduce((acc, row) => acc + pick(row), 0);
    return {
      from: range.from,
      to: range.to,
      reservations: {
        confirmed: sum(booked, (r) => r.confirmed),
        cancelled: sum(booked, (r) => r.cancelled),
        bookedHours: Math.round((sum(booked, (r) => r.minutes) / 60) * 10) / 10,
        byService: booked.map((r) => ({
          serviceId: r.serviceId,
          name: r.name,
          confirmed: r.confirmed,
          cancelled: r.cancelled,
          bookedHours: Math.round((r.minutes / 60) * 10) / 10,
          occupancyPercent: occupancy.get(r.serviceId) ?? null,
        })),
      },
      credits: {
        spent: -total("reservation", "request"),
        refunded: total("refund", "request_refund"),
        recharged: total("recharge"),
        adjusted: total("adjustment"),
      },
      requests: {
        open: sum(asked, (r) => r.open),
        delivered: sum(asked, (r) => r.delivered),
        cancelled: sum(asked, (r) => r.cancelled),
        byService: asked,
      },
    };
  }

  /**
   * Booked time over open time, per Service, for exclusive Resources: how full the rooms were
   * while the Building was open. Closures and days without opening hours count as no time.
   */
  private async occupancy(
    organizationId: string,
    range: Range,
    booked: { serviceId: string; buildingId: string; exclusiveMinutes: number }[],
  ) {
    const result = new Map<string, number | null>();
    if (booked.length === 0) return result;
    const buildingIds = [...new Set(booked.map((b) => b.buildingId))];
    const hours = await this.db
      .select()
      .from(buildingOpeningHours)
      .where(inArray(buildingOpeningHours.buildingId, buildingIds));
    const closures = await this.db
      .select()
      .from(buildingClosures)
      .where(inArray(buildingClosures.buildingId, buildingIds));
    const counts = await this.db
      .select({ serviceId: resources.serviceId, count: sql<number>`count(*)::int` })
      .from(resources)
      .where(
        and(
          eq(resources.organizationId, organizationId),
          eq(resources.capacity, 1),
          eq(resources.active, true),
          inArray(
            resources.serviceId,
            booked.map((b) => b.serviceId),
          ),
        ),
      )
      .groupBy(resources.serviceId);

    const days: string[] = [];
    for (let t = Math.floor(range.from.getTime() / DAY) * DAY; t < range.to.getTime(); t += DAY)
      days.push(new Date(t).toISOString().slice(0, 10));

    const openMinutes = new Map<string, number>();
    for (const buildingId of buildingIds) {
      let open = 0;
      for (const day of days) {
        if (closures.some((c) => c.buildingId === buildingId && c.day === day)) continue;
        const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
        const h = hours.find((x) => x.buildingId === buildingId && x.weekday === weekday);
        if (h) open += minutes(h.closesAt) - minutes(h.opensAt);
      }
      openMinutes.set(buildingId, open);
    }
    for (const b of booked) {
      const available =
        (counts.find((c) => c.serviceId === b.serviceId)?.count ?? 0) *
        (openMinutes.get(b.buildingId) ?? 0);
      result.set(
        b.serviceId,
        available > 0 ? Math.round((b.exclusiveMinutes / available) * 1000) / 10 : null,
      );
    }
    return result;
  }

  // ---- CSV reports ---------------------------------------------------------------------

  async reservationsCsv(organizationId: string, range: Range, serviceId?: string) {
    this.checkRange(range, 366);
    const rows = await this.db
      .select({
        id: reservations.id,
        service: services.name,
        resource: resources.name,
        account: clientAccounts.name,
        person: people.name,
        startsAt: reservations.startsAt,
        endsAt: reservations.endsAt,
        seats: reservations.seats,
        status: reservations.status,
        creditsCost: reservations.creditsCost,
        creditsRefunded: reservations.creditsRefunded,
        checkedInAt: reservations.checkedInAt,
      })
      .from(reservations)
      .innerJoin(services, eq(services.id, reservations.serviceId))
      .innerJoin(resources, eq(resources.id, reservations.resourceId))
      .innerJoin(clientAccounts, eq(clientAccounts.id, reservations.clientAccountId))
      .innerJoin(people, eq(people.id, reservations.personId))
      .where(
        and(
          eq(reservations.organizationId, organizationId),
          gte(reservations.startsAt, range.from),
          lt(reservations.startsAt, range.to),
          serviceId ? eq(reservations.serviceId, serviceId) : undefined,
        ),
      )
      .orderBy(asc(reservations.startsAt))
      .limit(ROW_LIMIT);
    return toCsv(
      [
        "id",
        "service",
        "resource",
        "client_account",
        "person",
        "starts_at",
        "ends_at",
        "seats",
        "status",
        "credits_cost",
        "credits_refunded",
        "checked_in_at",
      ],
      rows.map((r) => [
        r.id,
        r.service,
        r.resource,
        r.account,
        r.person,
        r.startsAt,
        r.endsAt,
        r.seats,
        r.status,
        r.creditsCost,
        r.creditsRefunded,
        r.checkedInAt,
      ]),
    );
  }

  /** Every movement of Credits, so consumption by account and Member can be added up. */
  async creditsCsv(organizationId: string, range: Range) {
    this.checkRange(range, 366);
    const rows = await this.db
      .select({
        id: ledgerEntries.id,
        at: ledgerEntries.createdAt,
        account: clientAccounts.name,
        person: people.name,
        kind: ledgerEntries.kind,
        amount: ledgerEntries.amount,
        reservationId: ledgerEntries.reservationId,
        requestId: ledgerEntries.requestId,
        note: ledgerEntries.note,
      })
      .from(ledgerEntries)
      .innerJoin(wallets, eq(wallets.id, ledgerEntries.walletId))
      .innerJoin(clientAccounts, eq(clientAccounts.id, wallets.clientAccountId))
      .leftJoin(people, eq(people.id, ledgerEntries.personId))
      .where(
        and(
          eq(ledgerEntries.organizationId, organizationId),
          gte(ledgerEntries.createdAt, range.from),
          lt(ledgerEntries.createdAt, range.to),
        ),
      )
      .orderBy(asc(ledgerEntries.createdAt))
      .limit(ROW_LIMIT);
    return toCsv(
      [
        "id",
        "at",
        "client_account",
        "person",
        "kind",
        "amount",
        "reservation_id",
        "request_id",
        "note",
      ],
      rows.map((r) => [
        r.id,
        r.at,
        r.account,
        r.person,
        r.kind,
        r.amount,
        r.reservationId,
        r.requestId,
        r.note,
      ]),
    );
  }

  /** One row per item of each Request (food, valet, stationery), or one blank-item row without. */
  async requestsCsv(organizationId: string, range: Range, serviceId?: string) {
    this.checkRange(range, 366);
    const rows = await this.db
      .select({
        id: serviceRequests.id,
        service: services.name,
        account: clientAccounts.name,
        person: people.name,
        createdAt: serviceRequests.createdAt,
        closedAt: serviceRequests.closedAt,
        status: serviceRequests.status,
        creditsCost: serviceRequests.creditsCost,
        item: requestItems.name,
        quantity: requestItems.quantity,
        unitCredits: requestItems.unitCredits,
      })
      .from(serviceRequests)
      .innerJoin(services, eq(services.id, serviceRequests.serviceId))
      .innerJoin(clientAccounts, eq(clientAccounts.id, serviceRequests.clientAccountId))
      .innerJoin(people, eq(people.id, serviceRequests.personId))
      .leftJoin(requestItems, eq(requestItems.requestId, serviceRequests.id))
      .where(
        and(
          eq(serviceRequests.organizationId, organizationId),
          gte(serviceRequests.createdAt, range.from),
          lt(serviceRequests.createdAt, range.to),
          serviceId ? eq(serviceRequests.serviceId, serviceId) : undefined,
        ),
      )
      .orderBy(asc(serviceRequests.createdAt), asc(requestItems.name))
      .limit(ROW_LIMIT);
    return toCsv(
      [
        "id",
        "service",
        "client_account",
        "person",
        "created_at",
        "closed_at",
        "status",
        "credits_cost",
        "item",
        "quantity",
        "unit_credits",
      ],
      rows.map((r) => [
        r.id,
        r.service,
        r.account,
        r.person,
        r.createdAt,
        r.closedAt,
        r.status,
        r.creditsCost,
        r.item,
        r.quantity,
        r.unitCredits,
      ]),
    );
  }

  async auditCsv(organizationId: string, range: Range) {
    this.checkRange(range, 366);
    const rows = await this.db
      .select()
      .from(auditRecords)
      .where(
        and(
          eq(auditRecords.organizationId, organizationId),
          gte(auditRecords.occurredAt, range.from),
          lt(auditRecords.occurredAt, range.to),
        ),
      )
      .orderBy(asc(auditRecords.occurredAt), asc(auditRecords.id))
      .limit(ROW_LIMIT);
    return toCsv(
      [
        "id",
        "occurred_at",
        "actor_kind",
        "actor_person_id",
        "action",
        "subject_type",
        "subject_id",
        "metadata",
      ],
      rows.map((r): Cell[] => [
        r.id,
        r.occurredAt,
        r.actorKind,
        r.actorPersonId,
        r.action,
        r.subjectType,
        r.subjectId,
        JSON.stringify(r.metadata),
      ]),
    );
  }
}
