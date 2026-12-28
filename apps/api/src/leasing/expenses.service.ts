import { inject } from "@needle-di/core";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { AuditService } from "../audit/audit.service.ts";
import { type Database, mustExist, type Tx } from "../db/client.ts";
import type { ExpenseKind } from "../db/enums.ts";
import { DB } from "../di.ts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "../http/errors.ts";
import { actsForOwner, ownedAccounts } from "./landlord.ts";

type Scope = { organizationId: string; actorId: string };

export interface ExpenseInput {
  kind: ExpenseKind;
  description?: string | null;
  /** What was paid in all, VAT included. */
  amountCents: number;
  vatCents?: number | null;
  issuedOn: string;
  paidOn?: string | null;
  supplier?: string | null;
  invoiceNumber?: string | null;
  /** The Lease whose lessee bears it. Without one, the Unit Owner does. */
  leaseId?: string | null;
}

/** What Staff may change from the table. */
export type ExpenseChanges = Partial<
  Pick<ExpenseInput, "kind" | "issuedOn" | "paidOn" | "amountCents" | "supplier" | "invoiceNumber">
>;

interface LockedExpense {
  id: string;
  ownerAccountId: string | null;
  amountCents: number;
  vatCents: number | null;
}

/**
 * Expenses and the Invoices behind them, recorded only. Each belongs to whoever owned the Unit when
 * it was recorded, and a sale does not move it (ADR 0023).
 */
export class ExpensesService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  async create(scope: Scope, input: ExpenseInput & { buildingId: string; unitId?: string | null }) {
    const { organizationId } = scope;
    const { buildingId, unitId, ...rest } = input;
    const place = unitId
      ? await this.db.orm.public.Units.where({ id: unitId, buildingId, organizationId })
          .select("ownerAccountId")
          .first()
      : await this.db.orm.public.Buildings.where({ id: buildingId, organizationId })
          .select("id")
          .first();
    // The same answer for a place that is not there and one that is not theirs.
    if (!place) throw new ForbiddenException();
    const ownerAccountId = "ownerAccountId" in place ? place.ownerAccountId : null;
    await this.assertOwner(scope, ownerAccountId);
    this.checkAmounts(input);
    if (input.leaseId) await this.assertLease(input.leaseId, unitId, ownerAccountId);
    const id = await this.db.transaction(async (tx) => {
      if (unitId) {
        // A sale locks the same row, so the owner cannot change halfway.
        const unit = await tx.orm.public.Units.where({ id: unitId }).forUpdate().firstOrThrow();
        if (unit.ownerAccountId !== ownerAccountId)
          throw new ConflictException("The unit changed owner; try again");
      }
      const created = await tx.orm.public.Expenses.create({
        organizationId,
        buildingId,
        unitId: unitId ?? null,
        ownerAccountId,
        ...this.columns(rest),
      });
      await this.record(tx, scope, "expense.created", created, { buildingId, unitId });
      return created.id;
    });
    return this.get(scope, id);
  }

  /** Corrects what was recorded. The place never changes: that is another Expense. */
  async update(scope: Scope, expenseId: string, input: ExpenseInput) {
    const expense = await this.asOwner(scope, expenseId);
    this.checkAmounts(input);
    // The Lease it already names may have gone to a new owner with the Unit since.
    if (input.leaseId && input.leaseId !== expense.leaseId)
      await this.assertLease(input.leaseId, expense.unitId, expense.ownerAccountId);
    await this.db.transaction(async (tx) => {
      mustExist(
        await tx.orm.public.Expenses.where({ id: expenseId }).updateFirst(this.columns(input)),
      );
      await this.record(tx, scope, "expense.updated", expense);
    });
    return this.get(scope, expenseId);
  }

  async remove(scope: Scope, expenseId: string) {
    const expense = await this.asOwner(scope, expenseId);
    await this.db.transaction(async (tx) => {
      await tx.orm.public.Expenses.where({ id: expenseId }).deleteAndCount();
      await this.record(tx, scope, "expense.deleted", expense);
    });
  }

  // ---- Several at once, from the table of Staff ---------------------------------------------

  /** Changes the same columns of one or more Expenses of the Organization: all of them or none. */
  async change(scope: Scope, expenseIds: string[], changes: ExpenseChanges) {
    return this.each(scope, expenseIds, async (tx, expense) => {
      const { supplier, invoiceNumber, ...rest } = changes;
      const { amountCents = expense.amountCents } = rest;
      this.checkAmounts({ amountCents, vatCents: expense.vatCents });
      await tx.orm.public.Expenses.where({ id: expense.id }).updateFirst({
        ...rest,
        ...(supplier !== undefined && { supplier: supplier?.trim() || null }),
        ...(invoiceNumber !== undefined && { invoiceNumber: invoiceNumber?.trim() || null }),
      });
      await this.record(tx, scope, "expense.updated", expense, { changed: Object.keys(changes) });
    });
  }

  async removeAll(scope: Scope, expenseIds: string[]) {
    return this.each(scope, expenseIds, async (tx, expense) => {
      await tx.orm.public.Expenses.where({ id: expense.id }).deleteAndCount();
      await this.record(tx, scope, "expense.deleted", expense);
    });
  }

  /** Those of a private owner, like those that are not there, make the whole call fail. */
  private each(
    { organizationId }: Scope,
    expenseIds: string[],
    act: (tx: Tx, expense: LockedExpense) => Promise<void>,
  ) {
    const ids = [...new Set(expenseIds)];
    return this.db.transaction(async (tx) => {
      const found = await tx.orm.public.Expenses.where({ organizationId, ownerAccountId: null })
        .where((r) => r.id.in(ids))
        .select("id", "ownerAccountId", "amountCents", "vatCents")
        // Always in the same order, so two calls over the same Expenses do not block each other.
        .orderBy((r) => r.id.asc())
        .forUpdate()
        .all();
      if (found.length !== ids.length) throw new ForbiddenException();
      for (const expense of found) await act(tx, expense);
    });
  }

  // ---- The file of the Invoice --------------------------------------------------------------

  async assertCanChange(scope: Scope, expenseId: string) {
    await this.asOwner(scope, expenseId);
  }

  /** Attaches the file, in place of the one there was. */
  async attach(
    scope: Scope,
    expenseId: string,
    file: { name: string; contentType: string; content: Uint8Array },
  ) {
    const expense = await this.asOwner(scope, expenseId);
    const document = { ...file, sizeBytes: file.content.byteLength };
    await this.db.transaction(async (tx) => {
      await tx.orm.public.ExpenseDocuments.upsert({
        create: { expenseId, ...document },
        update: { ...document, createdAt: new Date() },
        conflictOn: ["expenseId"],
      });
      await this.record(tx, scope, "expense.document_attached", expense);
    });
    return this.get(scope, expenseId);
  }

  async document(scope: Scope, expenseId: string) {
    await this.get(scope, expenseId);
    const document = await this.db.orm.public.ExpenseDocuments.whereUnique({ expenseId }).first();
    if (!document) throw new NotFoundException("The expense has no document");
    return document;
  }

  // ---- Reading ------------------------------------------------------------------------------

  /** What staff see: the Expenses of the Organization, never those of who bought a Unit. */
  async list(
    organizationId: string,
    filter: { buildingId?: string; unitId?: string; year?: number },
  ) {
    const rows = await this.detailed()
      .where({ organizationId, ownerAccountId: null })
      .with((q) => filter.buildingId && q.where({ buildingId: filter.buildingId }))
      .with((q) => filter.unitId && q.where({ unitId: filter.unitId }))
      .with(
        (q) =>
          filter.year !== undefined &&
          q.where((r) =>
            and(r.issuedOn.gte(`${filter.year}-01-01`), r.issuedOn.lte(`${filter.year}-12-31`)),
          ),
      )
      .orderBy([(r) => r.issuedOn.desc(), (r) => r.createdAt.desc()])
      .all();
    return rows.map((row) => this.view(row));
  }

  async get(scope: Scope, expenseId: string) {
    const row = await this.detailed()
      .where({ id: expenseId, organizationId: scope.organizationId })
      .first();
    if (!row) throw new NotFoundException("Expense not found");
    const lessee = row.lease?.lesseeAccountId;
    const allowed =
      (lessee && (await ownedAccounts(this.db, scope.actorId)).includes(lessee)) ||
      (await actsForOwner(this.db, scope, row.ownerAccountId, "expenses.view"));
    if (!allowed) throw new NotFoundException("Expense not found");
    return this.view(row);
  }

  /** Those of the accounts the Person administers: what they pay as owners or bear as lessees. */
  async mine(personId: string) {
    const accounts = await ownedAccounts(this.db, personId);
    if (accounts.length === 0) return [];
    const rows = await this.detailed()
      .where((r) =>
        or(
          r.ownerAccountId.in(accounts),
          r.lease.some((lease) => lease.lesseeAccountId.in(accounts)),
        ),
      )
      .orderBy([(r) => r.issuedOn.desc(), (r) => r.createdAt.desc()])
      .all();
    return rows.map((row) => ({
      ...this.view(row),
      as:
        row.ownerAccountId && accounts.includes(row.ownerAccountId)
          ? ("owner" as const)
          : ("lessee" as const),
    }));
  }

  // ---- Helpers ------------------------------------------------------------------------------

  private detailed() {
    return this.db.orm.public.Expenses.include("building", (r) => r.select("id", "name"))
      .include("unit", (r) => r.select("id", "name"))
      .include("lease", (r) =>
        r.select("id", "lesseeAccountId").include("lesseeAccount", (r) => r.select("id", "name")),
      )
      .include("document", (r) => r.select("name", "contentType", "sizeBytes"));
  }

  private view(
    row: NonNullable<Awaited<ReturnType<ReturnType<ExpensesService["detailed"]>["first"]>>>,
  ) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      building: row.building!,
      /** `null` is the whole Building. */
      unit: row.unit,
      kind: row.kind,
      description: row.description,
      amountCents: row.amountCents,
      vatCents: row.vatCents,
      issuedOn: row.issuedOn,
      paidOn: row.paidOn,
      supplier: row.supplier,
      invoiceNumber: row.invoiceNumber,
      /** Whose lessee bears it; `null` when the Unit Owner does. */
      lease: row.lease && { id: row.lease.id, lessee: row.lease.lesseeAccount! },
      document: row.document,
      createdAt: row.createdAt,
    };
  }

  private columns(input: ExpenseInput) {
    return {
      kind: input.kind,
      description: input.description?.trim() || null,
      amountCents: input.amountCents,
      vatCents: input.vatCents ?? null,
      issuedOn: input.issuedOn,
      paidOn: input.paidOn ?? null,
      supplier: input.supplier?.trim() || null,
      invoiceNumber: input.invoiceNumber?.trim() || null,
      leaseId: input.leaseId ?? null,
    };
  }

  private checkAmounts(input: Pick<ExpenseInput, "amountCents" | "vatCents">) {
    if ((input.vatCents ?? 0) > input.amountCents)
      throw new BadRequestException("The VAT cannot be more than the amount, which includes it");
  }

  private async assertLease(
    leaseId: string,
    unitId: string | null | undefined,
    landlordAccountId: string | null,
  ) {
    const lease =
      unitId &&
      (await this.db.orm.public.Leases.where({ id: leaseId, unitId, landlordAccountId })
        .select("id")
        .first());
    if (!lease) throw new BadRequestException("That lease is not of this unit and owner");
  }

  private async asOwner(scope: Scope, expenseId: string) {
    const expense = await this.db.orm.public.Expenses.where({
      id: expenseId,
      organizationId: scope.organizationId,
    }).first();
    if (!expense) throw new ForbiddenException();
    await this.assertOwner(scope, expense.ownerAccountId);
    return expense;
  }

  private async assertOwner(scope: Scope, ownerAccountId: string | null) {
    if (!(await actsForOwner(this.db, scope, ownerAccountId, "expenses.manage")))
      throw new ForbiddenException();
  }

  /** Staff read the audit trail, so the entry of a private owner's Expense says nothing about it. */
  private record(
    tx: Tx,
    scope: Scope,
    action: string,
    expense: { id: string; ownerAccountId: string | null },
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.record(tx, {
      organizationId: scope.organizationId,
      actor: { kind: "person", personId: scope.actorId },
      action,
      subject: { type: "expense", id: expense.id },
      metadata: expense.ownerAccountId ? undefined : metadata,
      private: expense.ownerAccountId !== null,
    });
  }
}
