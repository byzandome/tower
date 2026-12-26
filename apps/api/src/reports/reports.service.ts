import { type Database, instant } from "../db/client.ts";
import { and } from "@prisma/orm-postgres/orm-client";
import type { LedgerKind } from "../db/enums.ts";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { BadRequestException } from "../http/errors.ts";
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

export class ReportsService {
  constructor(private readonly db: Database = inject(DB)) {}

  /** `from` is included and `to` is not. Reports cover at most a year, the dashboard a quarter. */
  checkRange(range: Range, maxDays: number) {
    if (!(range.from < range.to)) throw new BadRequestException("`from` must be before `to`");
    if ((range.to.getTime() - range.from.getTime()) / DAY > maxDays)
      throw new BadRequestException(`Ask for at most ${maxDays} days at a time`);
  }

  // ---- Dashboard -----------------------------------------------------------------------

  async dashboard(organizationId: string, range: Range) {
    this.checkRange(range, 93);
    const booked = await this.db.query(
      this.db.raw.sql`
      SELECT r.service_id AS "serviceId", s.name, s.building_id AS "buildingId",
        (count(*) FILTER (WHERE r.status = 'confirmed'))::int AS confirmed,
        (count(*) FILTER (WHERE r.status = 'cancelled'))::int AS cancelled,
        (coalesce(sum(extract(epoch FROM r.ends_at - r.starts_at) / 60)
          FILTER (WHERE r.status = 'confirmed'), 0))::int AS minutes,
        (coalesce(sum(extract(epoch FROM r.ends_at - r.starts_at) / 60)
          FILTER (WHERE r.status = 'confirmed' AND r.exclusive), 0))::int AS "exclusiveMinutes"
      FROM reservations r JOIN services s ON s.id = r.service_id
      WHERE r.organization_id = ${organizationId}::uuid
        AND r.starts_at >= ${instant(range.from)} AND r.starts_at < ${instant(range.to)}
      GROUP BY r.service_id, s.name, s.building_id`
        .returnsRow({
          serviceId: "pg/uuid@1",
          name: "pg/text@1",
          buildingId: "pg/uuid@1",
          confirmed: "pg/int4@1",
          cancelled: "pg/int4@1",
          minutes: "pg/int4@1",
          exclusiveMinutes: "pg/int4@1",
        })
        .build(),
    );

    const occupancy = await this.occupancy(organizationId, range, booked);

    const ledger = await this.db.orm.public.LedgerEntries.where({ organizationId })
      .where((r) => and(r.createdAt.gte(range.from), r.createdAt.lt(range.to)))
      .groupBy("kind")
      .aggregate((agg) => ({ total: agg.sum("amount") }));
    const total = (...kinds: LedgerKind[]) =>
      ledger.filter((l) => kinds.includes(l.kind)).reduce((sum, l) => sum + (l.total ?? 0), 0);

    const asked = await this.db.query(
      this.db.raw.sql`
      SELECT q.service_id AS "serviceId", s.name,
        (count(*) FILTER (WHERE q.status = 'open'))::int AS open,
        (count(*) FILTER (WHERE q.status = 'delivered'))::int AS delivered,
        (count(*) FILTER (WHERE q.status = 'cancelled'))::int AS cancelled
      FROM service_requests q JOIN services s ON s.id = q.service_id
      WHERE q.organization_id = ${organizationId}::uuid
        AND q.created_at >= ${instant(range.from)} AND q.created_at < ${instant(range.to)}
      GROUP BY q.service_id, s.name`
        .returnsRow({
          serviceId: "pg/uuid@1",
          name: "pg/text@1",
          open: "pg/int4@1",
          delivered: "pg/int4@1",
          cancelled: "pg/int4@1",
        })
        .build(),
    );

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
    const hours = await this.db.orm.public.BuildingOpeningHours.where((r) =>
      r.buildingId.in(buildingIds),
    ).all();
    const closures = await this.db.orm.public.BuildingClosures.where((r) =>
      r.buildingId.in(buildingIds),
    ).all();
    const counts = await this.db.orm.public.Resources.where({
      organizationId,
      capacity: 1,
      active: true,
    })
      .where((r) => r.serviceId.in(booked.map((b) => b.serviceId)))
      .groupBy("serviceId")
      .aggregate((agg) => ({ count: agg.count() }));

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
    const found = await this.db.orm.public.Reservations.where({ organizationId })
      .where((r) => and(r.startsAt.gte(range.from), r.startsAt.lt(range.to)))
      .with((q) => serviceId && q.where({ serviceId }))
      .include("service", (r) => r.select("name"))
      .include("resource", (r) => r.select("name"))
      .include("clientAccount", (r) => r.select("name"))
      .include("person", (r) => r.select("name"))
      .orderBy((r) => r.startsAt.asc())
      .limit(ROW_LIMIT)
      .all();
    const rows = found.map((r) => ({
      ...r,
      service: r.service!.name,
      resource: r.resource!.name,
      account: r.clientAccount!.name,
      person: r.person!.name,
    }));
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
    const found = await this.db.orm.public.LedgerEntries.where({ organizationId })
      .where((r) => and(r.createdAt.gte(range.from), r.createdAt.lt(range.to)))
      .include("wallet", (r) => r.include("clientAccount", (r) => r.select("name")))
      .include("person", (r) => r.select("name"))
      .orderBy((r) => r.createdAt.asc())
      .limit(ROW_LIMIT)
      .all();
    const rows = found.map((r) => ({
      ...r,
      at: r.createdAt,
      account: r.wallet!.clientAccount!.name,
      person: r.person?.name ?? null,
    }));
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
    const found = await this.db.orm.public.ServiceRequests.where({ organizationId })
      .where((r) => and(r.createdAt.gte(range.from), r.createdAt.lt(range.to)))
      .with((q) => serviceId && q.where({ serviceId }))
      .include("service", (r) => r.select("name"))
      .include("clientAccount", (r) => r.select("name"))
      .include("person", (r) => r.select("name"))
      .include("requestItems", (r) => r.orderBy((r) => r.name.asc()))
      .orderBy((r) => r.createdAt.asc())
      .limit(ROW_LIMIT)
      .all();
    // One row per item, or a single row with blank item columns when there are none.
    const rows = found
      .flatMap((r) =>
        (r.requestItems.length > 0 ? r.requestItems : [null]).map((item) => ({
          ...r,
          service: r.service!.name,
          account: r.clientAccount!.name,
          person: r.person!.name,
          item: item?.name ?? null,
          quantity: item?.quantity ?? null,
          unitCredits: item?.unitCredits ?? null,
        })),
      )
      .slice(0, ROW_LIMIT);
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
    const rows = await this.db.orm.public.AuditRecords.where({ organizationId })
      .where((r) => and(r.occurredAt.gte(range.from), r.occurredAt.lt(range.to)))
      .orderBy([(r) => r.occurredAt.asc(), (r) => r.id.asc()])
      .limit(ROW_LIMIT)
      .all();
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
