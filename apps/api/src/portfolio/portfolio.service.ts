import { inject } from "@needle-di/core";
import { type Database, instant } from "../db/client.ts";
import type { ExpenseKind, LeaseState, UnitKind } from "../db/enums.ts";
import { DB } from "../di.ts";
import { staffCan } from "../leasing/landlord.ts";
import { euros, toCsv } from "../reports/csv.ts";

type Scope = { organizationId: string; actorId: string };

/** How many rows come when nobody says, and at most. */
export const ROWS = 100;
export const MAX_ROWS = 1000;
const CSV_ROWS = 50_000;
/** How far ahead the summary looks for Leases that end. */
export const ENDING_SOON_DAYS = 90;

export const UNIT_SORTS = ["name", "building", "kind", "person", "rent"] as const;
export const LEASE_SORTS = ["lessee", "building", "startsOn", "endsOn", "rent"] as const;
export const RESERVATION_SORTS = ["startsAt", "service", "building", "person", "cost"] as const;
export const RESERVATION_STATES = ["upcoming", "past", "cancelled"] as const;
export const EXPENSE_SORTS = ["issuedOn", "building", "kind", "supplier", "amount"] as const;

interface Rows<Column extends string> {
  /** Text to look for in the row. */
  q?: string;
  buildingId?: string;
  /** A column, or `-column` from the last to the first. */
  sort?: Column | `-${Column}`;
  /** How many rows to skip, and how many to bring after them. */
  offset?: number;
  limit?: number;
}

export interface UnitsFilter extends Rows<(typeof UNIT_SORTS)[number]> {
  kind?: UnitKind;
  /** `vacant` is that nobody leases it today, even if a Lease starts later. */
  state?: "leased" | "vacant" | "sold";
}

export interface LeasesFilter extends Rows<(typeof LEASE_SORTS)[number]> {
  state?: LeaseState;
  /** In force, and with its last day, agreed or real, at most this many days ahead. */
  endsWithinDays?: number;
  /** Whether the lessee accepted the Invitation. */
  joined?: boolean;
}

export interface ReservationsFilter extends Rows<(typeof RESERVATION_SORTS)[number]> {
  serviceId?: string;
  /** `upcoming` until it ends. */
  state?: (typeof RESERVATION_STATES)[number];
  /** Days of the Building in which it starts, both included. */
  from?: string;
  to?: string;
}

export interface ExpensesFilter extends Rows<(typeof EXPENSE_SORTS)[number]> {
  unitId?: string;
  kind?: ExpenseKind;
  from?: string;
  to?: string;
  paid?: boolean;
  borneBy?: "owner" | "lessee";
}

const int = "pg/int4@1";
const text = "pg/text@1";
const uuid = "pg/uuid@1";
/** For sums of cents: `int4` ends at 21 million euros. */
const cents = "pg/float8@1";
const orNull = <Codec extends string>(codecId: Codec) => ({ codecId, nullable: true }) as const;

/**
 * What Staff see across the Buildings of the Organization, as tables that PostgreSQL filters and
 * sorts, and that come in stretches. It only reads, and has nothing of what happens in a sold Unit (ADR 0022).
 */
export class PortfolioService {
  constructor(private readonly db: Database = inject(DB)) {}

  /** Each Building with how many Units it has in each state. */
  async buildings(scope: Scope, now = new Date()) {
    const leases = await this.canSeeLeases(scope);
    return this.db.query(
      this.sql`
      WITH found AS (${this.unitRows(scope, leases, now)})
      SELECT b.id, b.name, b.type::text AS type,
        count(u.id)::int AS units,
        (count(u.id) FILTER (WHERE u.state = 'leased'))::int AS leased,
        (count(u.id) FILTER (WHERE u.state = 'vacant'))::int AS vacant,
        (count(u.id) FILTER (WHERE u.state = 'sold'))::int AS sold,
        coalesce(sum(u."rentCents") FILTER (WHERE u.state = 'leased'), 0)::float8 AS "rentCents"
      FROM buildings b LEFT JOIN found u ON u."buildingId" = b.id
      WHERE b.organization_id = ${scope.organizationId}::uuid
      GROUP BY b.id
      ORDER BY lower(b.name)`
        .returnsRow({
          id: uuid,
          name: text,
          type: text,
          units: int,
          leased: int,
          vacant: int,
          sold: int,
          rentCents: cents,
        })
        .build(),
    );
  }

  async units(scope: Scope, filter: UnitsFilter, now = new Date()) {
    const leases = await this.canSeeLeases(scope);
    const { q, buildingId, kind, state } = filter;
    const where = this.all(
      buildingId && this.is`"buildingId" = ${buildingId}::uuid`,
      kind && this.is`kind = ${kind}`,
      state && this.is`state = ${state}`,
      q &&
        this.contains(this.column`concat_ws(' ', name, building, person, "cadastralReference")`, q),
    );
    const { column, descending } = this.order(filter.sort ?? "building", {
      name: this.column`lower(name)`,
      building: this.column`lower(building)`,
      kind: this.column`kind`,
      person: this.column`lower(person)`,
      rent: this.column`"rentCents"`,
    });
    const { rows, total } = await this.some(filter, (limit, offset) =>
      this.db.query(
        this.sql`
        WITH found AS (${this.unitRows(scope, leases, now)})
        SELECT id, name, kind, "buildingId", building, floor, state, person, "rentCents",
          "leasedFrom", (count(*) OVER ())::int AS total
        FROM found WHERE ${where}
        ORDER BY CASE WHEN ${descending} THEN ${column} END DESC NULLS LAST,
          CASE WHEN NOT ${descending} THEN ${column} END ASC NULLS LAST,
          lower(building), lower(name), id
        LIMIT ${limit} OFFSET ${offset}`
          .returnsRow({
            id: uuid,
            name: text,
            kind: text,
            buildingId: uuid,
            building: text,
            floor: orNull(text),
            state: orNull(text),
            person: orNull(text),
            rentCents: orNull(int),
            leasedFrom: orNull(text),
            total: int,
          })
          .build(),
      ),
    );
    return { rows, total };
  }

  async leases(scope: Scope, filter: LeasesFilter, now = new Date()) {
    const { q, buildingId, state, endsWithinDays, joined } = filter;
    const where = this.all(
      buildingId && this.is`"buildingId" = ${buildingId}::uuid`,
      state && this.is`state = ${state}`,
      endsWithinDays !== undefined &&
        this.is`state = 'in_force' AND "daysLeft" BETWEEN 0 AND ${endsWithinDays}`,
      joined !== undefined && this.is`joined = ${joined}`,
      q && this.contains(this.column`concat_ws(' ', lessee, unit, building)`, q),
    );
    const { column, descending } = this.order(filter.sort ?? "building", {
      lessee: this.column`lower(lessee)`,
      building: this.column`lower(building)`,
      startsOn: this.column`"startsOn"`,
      endsOn: this.column`coalesce("endedOn", "endsOn")`,
      rent: this.column`"rentCents"`,
    });
    const { rows, total, first } = await this.some(filter, (limit, offset) =>
      this.db.query(
        this.sql`
        WITH found AS (${this.leaseRows(scope, now)})
        SELECT id, "unitId", unit, "buildingId", building, lessee, joined, kind, state,
          "startsOn", "endsOn", "endedOn", "rentCents", (count(*) OVER ())::int AS total,
          (coalesce(sum("rentCents") FILTER (WHERE state = 'in_force') OVER (), 0))::float8
            AS "totalRentCents"
        FROM found WHERE ${where}
        ORDER BY CASE WHEN ${descending} THEN ${column} END DESC NULLS LAST,
          CASE WHEN NOT ${descending} THEN ${column} END ASC NULLS LAST,
          lower(building), lower(unit), "startsOn" DESC, id
        LIMIT ${limit} OFFSET ${offset}`
          .returnsRow({
            id: uuid,
            unitId: uuid,
            unit: text,
            buildingId: uuid,
            building: text,
            lessee: text,
            joined: "pg/bool@1",
            kind: text,
            state: text,
            startsOn: text,
            endsOn: orNull(text),
            endedOn: orNull(text),
            rentCents: int,
            total: int,
            totalRentCents: cents,
          })
          .build(),
      ),
    );
    return {
      rows: rows.map((found) => {
        const { totalRentCents: _, ...row } = found;
        return row;
      }),
      total,
      /** Of all the Leases found that are in force, not only of these rows. */
      totals: { rentCents: first?.totalRentCents ?? 0 },
    };
  }

  async reservations(scope: Scope, filter: ReservationsFilter, now = new Date()) {
    const { q, buildingId, serviceId, state, from, to } = filter;
    const where = this.all(
      buildingId && this.is`"buildingId" = ${buildingId}::uuid`,
      serviceId && this.is`"serviceId" = ${serviceId}::uuid`,
      state && this.is`state = ${state}`,
      from && this.is`day >= ${from}::text::date`,
      to && this.is`day <= ${to}::text::date`,
      q &&
        this.contains(this.column`concat_ws(' ', service, resource, building, person, account)`, q),
    );
    const { column, descending } = this.order(filter.sort ?? "-startsAt", {
      startsAt: this.column`"startsAt"`,
      service: this.column`lower(service)`,
      building: this.column`lower(building)`,
      person: this.column`lower(person)`,
      cost: this.column`"costCents"`,
    });
    const { rows, total, first } = await this.some(filter, (limit, offset) =>
      this.db.query(
        this.sql`
        WITH found AS (
          SELECT r.id, s.id AS "serviceId", s.name AS service, o.name AS resource,
            b.id AS "buildingId", b.name AS building, b.time_zone AS "timeZone",
            p.name AS person, a.name AS account, r.seats,
            to_char(r.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "startsAt",
            to_char(r.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "endsAt",
            (r.starts_at AT TIME ZONE b.time_zone)::date AS day,
            CASE WHEN r.status = 'cancelled' THEN 'cancelled'
              WHEN r.ends_at > ${instant(now)}::timestamptz THEN 'upcoming'
              ELSE 'past' END AS state,
            r.cost_cents - coalesce(r.refunded_cents, 0) AS "costCents"
          FROM reservations r
          JOIN services s ON s.id = r.service_id
          JOIN resources o ON o.id = r.resource_id
          JOIN buildings b ON b.id = s.building_id
          JOIN people p ON p.id = r.person_id
          JOIN client_accounts a ON a.id = r.client_account_id
          WHERE r.organization_id = ${scope.organizationId}::uuid
        )
        SELECT id, "serviceId", service, resource, "buildingId", building, "timeZone", person,
          account, seats, "startsAt", "endsAt", state, "costCents",
          (count(*) OVER ())::int AS total,
          (sum("costCents") OVER ())::float8 AS "totalCostCents"
        FROM found WHERE ${where}
        ORDER BY CASE WHEN ${descending} THEN ${column} END DESC NULLS LAST,
          CASE WHEN NOT ${descending} THEN ${column} END ASC NULLS LAST,
          "startsAt", id
        LIMIT ${limit} OFFSET ${offset}`
          .returnsRow({
            id: uuid,
            serviceId: uuid,
            service: text,
            resource: text,
            buildingId: uuid,
            building: text,
            timeZone: text,
            person: text,
            account: text,
            seats: int,
            startsAt: text,
            endsAt: text,
            state: text,
            costCents: int,
            total: int,
            totalCostCents: cents,
          })
          .build(),
      ),
    );
    return {
      rows: rows.map((found) => {
        const { totalCostCents: _, ...row } = found;
        return row;
      }),
      total,
      /** What all the Reservations found cost, less what cancelling gave back. */
      totals: { costCents: first?.totalCostCents ?? 0 },
    };
  }

  async expenses(scope: Scope, filter: ExpensesFilter) {
    const { rows, total, first } = await this.some(filter, (limit, offset) =>
      this.findExpenses(scope, filter, limit, offset),
    );
    return {
      rows: rows.map((found) => {
        const { sumCents: _, pendingCents: __, lesseeCents: ___, ...row } = found;
        return row;
      }),
      total,
      /** Of all the Expenses found, not only of these rows. */
      totals: {
        amountCents: first?.sumCents ?? 0,
        pendingCents: first?.pendingCents ?? 0,
        lesseeCents: first?.lesseeCents ?? 0,
      },
    };
  }

  /** The same Expenses as the table, all of them, for a spreadsheet. */
  async expensesCsv(scope: Scope, filter: ExpensesFilter) {
    const rows = await this.findExpenses(scope, filter, CSV_ROWS, 0);
    return toCsv(
      [
        "id",
        "issued_on",
        "building",
        "unit",
        "kind",
        "supplier",
        "invoice_number",
        "description",
        "amount_eur",
        "vat_eur",
        "paid_on",
        "borne_by_lessee",
      ],
      rows.map((r) => [
        r.id,
        r.issuedOn,
        r.building,
        r.unit,
        r.kind,
        r.supplier,
        r.invoiceNumber,
        r.description,
        euros(r.amountCents),
        r.vatCents === null ? null : euros(r.vatCents),
        r.paidOn,
        r.lessee,
      ]),
    );
  }

  private findExpenses(scope: Scope, filter: ExpensesFilter, limit: number, offset: number) {
    const { q, buildingId, unitId, kind, from, to, paid, borneBy } = filter;
    const where = this.all(
      buildingId && this.is`e.building_id = ${buildingId}::uuid`,
      unitId && this.is`e.unit_id = ${unitId}::uuid`,
      kind && this.is`e.kind::text = ${kind}`,
      from && this.is`e.issued_on >= ${from}::text::date`,
      to && this.is`e.issued_on <= ${to}::text::date`,
      paid !== undefined && this.is`(e.paid_on IS NOT NULL) = ${paid}`,
      borneBy && this.is`(e.lease_id IS NOT NULL) = ${borneBy === "lessee"}`,
      q &&
        this.contains(
          this
            .column`concat_ws(' ', e.supplier, e.invoice_number, e.description, u.name, b.name, a.name)`,
          q,
        ),
    );
    const { column, descending } = this.order(filter.sort ?? "-issuedOn", {
      issuedOn: this.column`e.issued_on`,
      building: this.column`lower(b.name)`,
      kind: this.column`e.kind::text`,
      supplier: this.column`lower(e.supplier)`,
      amount: this.column`e.amount_cents`,
    });
    return this.db.query(
      this.sql`
        SELECT e.id, e.kind::text AS kind, e.issued_on::text AS "issuedOn",
          e.paid_on::text AS "paidOn", e.amount_cents AS "amountCents", e.supplier,
          e.invoice_number AS "invoiceNumber",
          e.description, e.vat_cents AS "vatCents", b.id AS "buildingId", b.name AS building,
          u.id AS "unitId", u.name AS unit, a.name AS lessee,
          (d.expense_id IS NOT NULL) AS "hasDocument",
          (count(*) OVER ())::int AS total,
          (sum(e.amount_cents) OVER ())::float8 AS "sumCents",
          (coalesce(sum(e.amount_cents) FILTER (WHERE e.paid_on IS NULL) OVER (), 0))::float8
            AS "pendingCents",
          (coalesce(sum(e.amount_cents) FILTER (WHERE e.lease_id IS NOT NULL) OVER (), 0))::float8
            AS "lesseeCents"
        FROM expenses e
        JOIN buildings b ON b.id = e.building_id
        LEFT JOIN units u ON u.id = e.unit_id
        LEFT JOIN leases l ON l.id = e.lease_id
        LEFT JOIN client_accounts a ON a.id = l.lessee_account_id
        LEFT JOIN expense_documents d ON d.expense_id = e.id
        WHERE e.organization_id = ${scope.organizationId}::uuid AND e.owner_account_id IS NULL
          AND ${where}
        ORDER BY CASE WHEN ${descending} THEN ${column} END DESC NULLS LAST,
          CASE WHEN NOT ${descending} THEN ${column} END ASC NULLS LAST,
          e.issued_on DESC, e.created_at DESC, e.id
        LIMIT ${limit} OFFSET ${offset}`
        .returnsRow({
          id: uuid,
          kind: text,
          issuedOn: text,
          paidOn: orNull(text),
          amountCents: int,
          supplier: orNull(text),
          invoiceNumber: orNull(text),
          description: orNull(text),
          vatCents: orNull(int),
          buildingId: uuid,
          building: text,
          unitId: orNull(uuid),
          unit: orNull(text),
          lessee: orNull(text),
          hasDocument: "pg/bool@1",
          total: int,
          sumCents: cents,
          pendingCents: cents,
          lesseeCents: cents,
        })
        .build(),
    );
  }

  /** What needs attention, and how the portfolio is. A part the actor may not see is `null`. */
  async summary(scope: Scope, now = new Date()) {
    const [leases, expenses] = await Promise.all([
      this.canSeeLeases(scope),
      staffCan(this.db, scope, "expenses.view"),
    ]);
    const [units, attention, months] = await Promise.all([
      this.db.query(
        this.sql`
        WITH found AS (${this.unitRows(scope, leases, now)})
        SELECT (count(*) FILTER (WHERE state = 'leased'))::int AS leased,
          (count(*) FILTER (WHERE state = 'vacant'))::int AS vacant,
          (count(*) FILTER (WHERE state = 'sold'))::int AS sold
        FROM found`
          .returnsRow({ leased: int, vacant: int, sold: int })
          .build(),
      ),
      this.db.query(
        this.sql`
        WITH found AS (${this.leaseRows(scope, now)})
        SELECT (count(*) FILTER (WHERE state = 'in_force'
            AND "daysLeft" BETWEEN 0 AND ${ENDING_SOON_DAYS}))::int AS "endingSoon",
          (count(*) FILTER (WHERE NOT joined AND state <> 'ended'))::int AS "notJoined",
          (coalesce(sum("rentCents") FILTER (WHERE state = 'in_force'), 0))::float8 AS "rentCents"
        FROM found WHERE ${leases}`
          .returnsRow({ endingSoon: int, notJoined: int, rentCents: cents })
          .build(),
      ),
      this.db.query(
        this.sql`
        SELECT to_char(m.month, 'YYYY-MM') AS month,
          (coalesce(sum(e.amount_cents), 0))::float8 AS "amountCents"
        FROM generate_series(
          date_trunc('month', ${instant(now)}::timestamptz AT TIME ZONE 'UTC') - interval '11 months',
          date_trunc('month', ${instant(now)}::timestamptz AT TIME ZONE 'UTC'),
          interval '1 month') AS m(month)
        LEFT JOIN expenses e ON e.organization_id = ${scope.organizationId}::uuid
          AND e.owner_account_id IS NULL AND ${expenses}
          AND e.issued_on >= m.month AND e.issued_on < m.month + interval '1 month'
        GROUP BY m.month ORDER BY m.month`
          .returnsRow({ month: text, amountCents: cents })
          .build(),
      ),
    ]);
    const unpaid = expenses && (await this.expenses(scope, { paid: false, limit: 1 }));
    return {
      endingSoonDays: ENDING_SOON_DAYS,
      units: leases ? units[0]! : null,
      leases: leases ? attention[0]! : null,
      expenses: unpaid
        ? { unpaid: unpaid.total, unpaidCents: unpaid.totals.amountCents, byMonth: months }
        : null,
    };
  }

  // ---- The rows ---------------------------------------------------------------------------

  /** Every Unit with its state today. Without `leases`, only whether it is sold. */
  private unitRows(scope: Scope, leases: boolean, now: Date) {
    return this.sql`
      SELECT u.id, u.name, u.kind::text AS kind, b.id AS "buildingId", b.name AS building,
        f.name AS floor, u.cadastral_reference AS "cadastralReference",
        CASE WHEN u.owner_account_id IS NOT NULL THEN 'sold'
          WHEN NOT ${leases} THEN NULL
          WHEN l.starts_on <= d.today THEN 'leased'
          ELSE 'vacant' END AS state,
        coalesce(o.name, l.lessee) AS person,
        l.rent_cents AS "rentCents",
        CASE WHEN l.starts_on > d.today THEN l.starts_on::text END AS "leasedFrom"
      FROM units u
      JOIN buildings b ON b.id = u.building_id
      CROSS JOIN LATERAL (
        SELECT (${instant(now)}::timestamptz AT TIME ZONE b.time_zone)::date AS today
      ) d
      LEFT JOIN floors f ON f.id = u.floor_id
      LEFT JOIN client_accounts o ON o.id = u.owner_account_id
      LEFT JOIN LATERAL (
        SELECT x.starts_on, x.rent_cents, a.name AS lessee
        FROM leases x JOIN client_accounts a ON a.id = x.lessee_account_id
        WHERE x.unit_id = u.id AND u.owner_account_id IS NULL AND ${leases}
          AND (x.ended_on IS NULL OR x.ended_on >= d.today)
        ORDER BY x.starts_on LIMIT 1
      ) l ON true
      WHERE u.organization_id = ${scope.organizationId}::uuid`.returnsRow({ id: uuid });
  }

  /** Every Lease of the Organization as the landlord. */
  private leaseRows(scope: Scope, now: Date) {
    return this.sql`
      SELECT l.id, u.id AS "unitId", u.name AS unit, b.id AS "buildingId", b.name AS building,
        a.name AS lessee,
        EXISTS (SELECT 1 FROM client_account_members m
          WHERE m.client_account_id = a.id AND m.role = 'owner') AS joined,
        l.kind::text AS kind,
        CASE WHEN l.ended_on < d.today THEN 'ended'
          WHEN l.starts_on > d.today THEN 'upcoming'
          ELSE 'in_force' END AS state,
        l.starts_on::text AS "startsOn", l.ends_on::text AS "endsOn",
        l.ended_on::text AS "endedOn", coalesce(l.ended_on, l.ends_on) - d.today AS "daysLeft",
        l.rent_cents AS "rentCents"
      FROM leases l
      JOIN units u ON u.id = l.unit_id
      JOIN buildings b ON b.id = u.building_id
      JOIN client_accounts a ON a.id = l.lessee_account_id
      CROSS JOIN LATERAL (
        SELECT (${instant(now)}::timestamptz AT TIME ZONE b.time_zone)::date AS today
      ) d
      WHERE l.organization_id = ${scope.organizationId}::uuid AND l.landlord_account_id IS NULL`.returnsRow(
      { id: uuid },
    );
  }

  // ---- Pieces of SQL ----------------------------------------------------------------------

  private get sql() {
    return this.db.raw.sql;
  }

  /** A condition. Values in the template always travel as parameters. */
  private is(...template: Parameters<Database["raw"]["sql"]>) {
    return this.sql(...template).returns("pg/bool@1");
  }

  /** Something to sort by or search in. */
  private column(...template: Parameters<Database["raw"]["sql"]>) {
    return this.sql(...template).returns(text);
  }

  private all(...conditions: (ReturnType<PortfolioService["is"]> | false | "" | undefined)[]) {
    return conditions.reduce<ReturnType<PortfolioService["is"]>>(
      (all, next) => (next ? this.is`(${all}) AND (${next})` : all),
      this.is`true`,
    );
  }

  private contains(column: ReturnType<PortfolioService["column"]>, q: string) {
    return this.is`strpos(lower(${column}), lower(${q})) > 0`;
  }

  private order<Column extends string>(
    sort: Column | `-${Column}`,
    columns: Record<Column, ReturnType<PortfolioService["column"]>>,
  ) {
    const descending = sort.startsWith("-");
    return { descending, column: columns[(descending ? sort.slice(1) : sort) as Column] };
  }

  /** A stretch of the rows. The total and the sums come in every row, so past the end one is read. */
  private async some<Row extends { total: number }>(
    { offset = 0, limit = ROWS }: { offset?: number; limit?: number },
    read: (limit: number, offset: number) => PromiseLike<Row[]>,
  ) {
    const found = await read(limit, offset);
    const first = found[0] ?? (offset > 0 ? (await read(1, 0))[0] : undefined);
    return {
      rows: found.map((found) => {
        const { total: _, ...row } = found;
        return row;
      }),
      total: first?.total ?? 0,
      first,
    };
  }

  private async canSeeLeases(scope: Scope) {
    return staffCan(this.db, scope, "leases.view");
  }
}
