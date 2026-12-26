import { type Database, type Executor, mustExist, type Tx } from "../db/client.ts";
import { and } from "@prisma/orm-postgres/orm-client";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
} from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";

export type { Tx };

/** The calendar month of an instant, YYYY-MM in UTC. Wallets span Buildings, so no one zone fits. */
export const periodOf = (instant: Date) => instant.toISOString().slice(0, 7);

const periodRange = (period: string) => {
  const start = new Date(`${period}-01T00:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  return { start, end };
};

const notEnough = (message: string) => new HttpException(message, 402);

interface Access {
  clientAccountId: string;
  /** The Account Owner. */
  owner: boolean;
  member: boolean;
  canView: boolean;
  canManage: boolean;
}

export class CreditsService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  // ---- Used by Booking, inside its transaction -----------------------------------------

  /**
   * Locks the Wallet. Callers that also take other locks (a Resource, a time slot) call this
   * first, so every transaction takes them in the same order and none can deadlock.
   */
  async lock(tx: Tx, organizationId: string, clientAccountId: string, now = new Date()) {
    await this.lockedWallet(tx, organizationId, clientAccountId, now);
  }

  /** Takes the Credits of a Reservation or Request. It fails, and so does the caller, if they are not there. */
  async charge(
    tx: Tx,
    input: {
      organizationId: string;
      clientAccountId: string;
      personId: string;
      /** What the Credits are for: exactly one of a Reservation or a Request. */
      reservationId?: string;
      requestId?: string;
      amount: number;
    },
    now = new Date(),
  ) {
    if (input.amount === 0) return;
    const wallet = await this.lockedWallet(tx, input.organizationId, input.clientAccountId, now);
    const balance = await this.balanceOf(tx, wallet.id);
    if (balance < input.amount) throw notEnough("The account does not have enough credits");

    const allocation = await tx.orm.public.Allocations.where({
      walletId: wallet.id,
      personId: input.personId,
    }).first();
    if (allocation) {
      const left = await this.remaining(tx, wallet.id, input.personId, allocation, now);
      if (left < input.amount) throw notEnough("This exceeds your credit allocation for the month");
    }
    await tx.orm.public.LedgerEntries.create({
      organizationId: input.organizationId,
      walletId: wallet.id,
      amount: -input.amount,
      kind: input.requestId ? "request" : "reservation",
      personId: input.personId,
      reservationId: input.reservationId,
      requestId: input.requestId,
    });
  }

  /** Gives back Credits of a cancelled Reservation or Request. At most once for each. */
  async refund(
    tx: Tx,
    input: {
      organizationId: string;
      clientAccountId: string;
      personId: string;
      /** What the Credits are for: exactly one of a Reservation or a Request. */
      reservationId?: string;
      requestId?: string;
      amount: number;
    },
    now = new Date(),
  ) {
    if (input.amount === 0) return;
    const wallet = await this.lockedWallet(tx, input.organizationId, input.clientAccountId, now);
    await tx.orm.public.LedgerEntries.create({
      organizationId: input.organizationId,
      walletId: wallet.id,
      amount: input.amount,
      kind: input.requestId ? "request_refund" : "refund",
      personId: input.personId,
      reservationId: input.reservationId,
      requestId: input.requestId,
    });
  }

  // ---- Wallet ----------------------------------------------------------------------------

  async wallet(organizationId: string, clientAccountId: string, actorId: string, now = new Date()) {
    const access = await this.access(organizationId, clientAccountId, actorId);
    return this.db.transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, now);
      const allocation = await tx.orm.public.Allocations.where({
        walletId: wallet.id,
        personId: actorId,
      }).first();
      return {
        id: wallet.id,
        clientAccountId,
        balance: await this.balanceOf(tx, wallet.id),
        monthlyRecharge: wallet.monthlyRecharge,
        mine:
          access.member && !access.owner
            ? allocation
              ? {
                  monthlyLimit: allocation.monthlyLimit,
                  remaining: await this.remaining(tx, wallet.id, actorId, allocation, now),
                }
              : null
            : null,
      };
    });
  }

  /** Members see the entries they caused; the Account Owner and staff see all of them. */
  async entries(
    organizationId: string,
    clientAccountId: string,
    actorId: string,
    options: { limit: number; before?: Date },
  ) {
    const access = await this.access(organizationId, clientAccountId, actorId);
    const wallet = await this.walletOf(this.db, organizationId, clientAccountId);
    if (!wallet) return [];
    const everything = access.owner || access.canView;
    return this.db.orm.public.LedgerEntries.where({ walletId: wallet.id })
      .with((q) => !everything && q.where({ personId: actorId }))
      .with((q) => options.before && q.where((r) => r.createdAt.lt(options.before!)))
      .orderBy([(r) => r.createdAt.desc(), (r) => r.id.desc()])
      .limit(options.limit)
      .all();
  }

  /** Staff adds or removes Credits. The balance cannot go below zero. */
  async adjust(
    organizationId: string,
    clientAccountId: string,
    actorId: string,
    input: { amount: number; note: string },
    now = new Date(),
  ) {
    if (!Number.isInteger(input.amount) || input.amount === 0)
      throw new BadRequestException("The amount must be a whole number other than zero");
    await this.account(organizationId, clientAccountId);
    return this.db.transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, now);
      const balance = await this.balanceOf(tx, wallet.id);
      if (balance + input.amount < 0)
        throw new ConflictException("That would leave the wallet below zero");
      const entry = await tx.orm.public.LedgerEntries.create({
        organizationId,
        walletId: wallet.id,
        amount: input.amount,
        kind: "adjustment",
        note: input.note,
      });
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "wallet.adjusted",
        subject: { type: "wallet", id: wallet.id },
        metadata: { amount: input.amount, entryId: entry.id },
      });
      return entry;
    });
  }

  async setRecharge(
    organizationId: string,
    clientAccountId: string,
    actorId: string,
    monthlyCredits: number,
  ) {
    await this.account(organizationId, clientAccountId);
    return this.db.transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, null);
      const updated = mustExist(
        await tx.orm.public.Wallets.where({ id: wallet.id }).updateFirst({
          monthlyRecharge: monthlyCredits,
        }),
      );
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "wallet.recharge_set",
        subject: { type: "wallet", id: wallet.id },
        metadata: { monthlyCredits },
      });
      return updated;
    });
  }

  // ---- Allocations -----------------------------------------------------------------------

  async listAllocations(
    organizationId: string,
    clientAccountId: string,
    actorId: string,
    now = new Date(),
  ) {
    const access = await this.access(organizationId, clientAccountId, actorId);
    if (!access.owner && !access.canView) throw new ForbiddenException();
    return this.db.transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, now);
      const memberRows = await tx.orm.public.ClientAccountMembers.where({ clientAccountId })
        .select("personId", "role")
        .include("person", (r) => r.select("name"))
        .orderBy((r) => r.person.name.asc())
        .all();
      const members = memberRows.map((m) => ({
        personId: m.personId,
        role: m.role,
        name: m.person!.name,
      }));
      const rows = await tx.orm.public.Allocations.where({ walletId: wallet.id }).all();
      const result = [];
      for (const member of members) {
        const allocation = rows.find((r) => r.personId === member.personId);
        result.push({
          personId: member.personId,
          name: member.name,
          role: member.role,
          monthlyLimit: allocation?.monthlyLimit ?? null,
          remaining: allocation
            ? await this.remaining(tx, wallet.id, member.personId, allocation, now)
            : null,
        });
      }
      return result;
    });
  }

  /** `null` removes the limit. The Account Owner is never limited. */
  async setAllocation(
    organizationId: string,
    clientAccountId: string,
    actorId: string,
    personId: string,
    monthlyLimit: number | null,
    now = new Date(),
  ) {
    const access = await this.access(organizationId, clientAccountId, actorId);
    if (!access.owner && !access.canManage) throw new ForbiddenException();
    const member = await this.db.orm.public.ClientAccountMembers.where({
      clientAccountId,
      personId,
    })
      .select("role")
      .first();
    if (!member) throw new NotFoundException("Member not found");
    if (member.role === "owner") throw new BadRequestException("The Account Owner is not limited");

    return this.db.transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, now);
      if (monthlyLimit === null) {
        await tx.orm.public.Allocations.where({ walletId: wallet.id, personId }).deleteAndCount();
      } else {
        await tx.orm.public.Allocations.upsert({
          create: { organizationId, walletId: wallet.id, personId, monthlyLimit },
          update: { monthlyLimit, updatedAt: now },
          conflictOn: ["walletId", "personId"],
        });
      }
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "allocation.set",
        subject: { type: "wallet", id: wallet.id },
        metadata: { personId, monthlyLimit },
      });
      return { personId, monthlyLimit };
    });
  }

  // ---- Credit Requests -------------------------------------------------------------------

  async requestCredits(
    organizationId: string,
    clientAccountId: string,
    personId: string,
    input: { amount: number; reason?: string },
    now = new Date(),
  ) {
    const access = await this.access(organizationId, clientAccountId, personId);
    if (!access.member) throw new ForbiddenException("You are not a member of that account");
    if (access.owner) throw new BadRequestException("The Account Owner is not limited");
    return this.db.transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, now);
      const request = await tx.orm.public.CreditRequests.create({
        organizationId,
        walletId: wallet.id,
        personId,
        amount: input.amount,
        reason: input.reason ?? null,
      });
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId },
        action: "credit_request.created",
        subject: { type: "credit_request", id: request.id },
        metadata: { amount: input.amount },
      });
      return request;
    });
  }

  async listRequests(
    organizationId: string,
    clientAccountId: string,
    actorId: string,
    status?: "pending" | "approved" | "rejected",
  ) {
    const access = await this.access(organizationId, clientAccountId, actorId);
    const wallet = await this.walletOf(this.db, organizationId, clientAccountId);
    if (!wallet) return [];
    const everything = access.owner || access.canView;
    return this.db.orm.public.CreditRequests.where({ walletId: wallet.id })
      .with((q) => !everything && q.where({ personId: actorId }))
      .with((q) => status && q.where({ status }))
      .orderBy((r) => r.createdAt.desc())
      .all();
  }

  /** Approving raises the Member's Allocation by the amount for the current month. */
  async decide(
    organizationId: string,
    clientAccountId: string,
    actorId: string,
    requestId: string,
    decision: "approved" | "rejected",
    now = new Date(),
  ) {
    const access = await this.access(organizationId, clientAccountId, actorId);
    if (!access.owner && !access.canManage) throw new ForbiddenException();
    const wallet = await this.walletOf(this.db, organizationId, clientAccountId);
    const found = wallet
      ? await this.db.orm.public.CreditRequests.where({ id: requestId, walletId: wallet.id })
          .select("id")
          .first()
      : null;
    if (!found) throw new NotFoundException("Credit request not found");

    return this.db.transaction(async (tx) => {
      // Only a pending request can be decided, and only once, however the calls race.
      const claimed = await tx.orm.public.CreditRequests.where({
        id: requestId,
        status: "pending",
      }).updateAndCount({
        status: decision,
        decidedBy: actorId,
        decidedAt: now,
        period: decision === "approved" ? periodOf(now) : null,
      });
      if (claimed === 0) throw new ConflictException("This request was already decided");
      const decided = await tx.orm.public.CreditRequests.whereUnique({
        id: requestId,
      }).firstOrThrow();
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: `credit_request.${decision}`,
        subject: { type: "credit_request", id: requestId },
        metadata: { amount: decided.amount },
      });
      return decided;
    });
  }

  // ---- Internals -------------------------------------------------------------------------

  private async account(organizationId: string, clientAccountId: string) {
    const account = await this.db.orm.public.ClientAccounts.where({
      id: clientAccountId,
      organizationId,
    })
      .select("id")
      .first();
    if (!account) throw new NotFoundException("Client account not found");
  }

  /** Who the actor is for this account. Strangers with no staff permission are refused. */
  private async access(
    organizationId: string,
    clientAccountId: string,
    actorId: string,
  ): Promise<Access> {
    await this.account(organizationId, clientAccountId);
    const member = await this.db.orm.public.ClientAccountMembers.where({
      clientAccountId,
      personId: actorId,
    })
      .select("role")
      .first();
    const staff = await this.db.orm.public.Memberships.where({ organizationId, personId: actorId })
      .include("role", (r) => r.select("permissions"))
      .first();
    const canManage = Boolean(staff?.role!.permissions.includes("credits.manage"));
    const canView = canManage || Boolean(staff?.role!.permissions.includes("credits.view"));
    if (!member && !canView) throw new ForbiddenException();
    return {
      clientAccountId,
      owner: member?.role === "owner",
      member: Boolean(member),
      canView,
      canManage,
    };
  }

  private walletOf(executor: Executor, organizationId: string, clientAccountId: string) {
    return executor.orm.public.Wallets.where({ organizationId, clientAccountId }).first();
  }

  /**
   * The Wallet of an account, created on first use, with its row locked until the transaction
   * ends so that charges, refunds and recharges of one Wallet happen one after another. This is
   * also where the monthly recharge lands: the first touch of a new month adds it, once (pass
   * `null` to skip it).
   */
  private async lockedWallet(
    tx: Tx,
    organizationId: string,
    clientAccountId: string,
    now: Date | null,
  ) {
    await tx.orm.public.Wallets.createAndCount([{ organizationId, clientAccountId }], {
      onConflict: "skip",
    });
    const locked = tx.raw.sql`
      SELECT id, monthly_recharge AS "monthlyRecharge" FROM wallets
      WHERE organization_id = ${organizationId}::uuid AND client_account_id = ${clientAccountId}::uuid
      FOR UPDATE`
      .returnsRow({ id: "pg/uuid@1", monthlyRecharge: "pg/int4@1" })
      .build();
    const [wallet] = await tx.query(locked);
    if (now && wallet!.monthlyRecharge > 0) {
      // Raw, because the ORM cannot skip a conflict with a partial index: one recharge per month.
      const recharge = tx.raw.sql`
        INSERT INTO ledger_entries (organization_id, wallet_id, amount, kind, period)
        VALUES (${organizationId}::uuid, ${wallet!.id}::uuid, ${wallet!.monthlyRecharge},
                'recharge', ${periodOf(now)})
        ON CONFLICT DO NOTHING`
        .affectedCount()
        .build();
      await tx.execute(recharge);
    }
    return wallet!;
  }

  private async balanceOf(executor: Executor, walletId: string) {
    const { total } = await executor.orm.public.LedgerEntries.where({ walletId }).aggregate(
      (agg) => ({ total: agg.sum("amount") }),
    );
    return total ?? 0;
  }

  /** What a limited Member can still spend this month: limit plus approved extras, minus spent. */
  private async remaining(
    executor: Executor,
    walletId: string,
    personId: string,
    allocation: { monthlyLimit: number },
    now: Date,
  ) {
    const period = periodOf(now);
    const { start, end } = periodRange(period);
    const spent = await executor.orm.public.LedgerEntries.where({ walletId, personId })
      .where((r) => r.kind.in(["reservation", "refund", "request", "request_refund"]))
      .where((r) => and(r.createdAt.gte(start), r.createdAt.lt(end)))
      .aggregate((agg) => ({ total: agg.sum("amount") }));
    const extra = await executor.orm.public.CreditRequests.where({
      walletId,
      personId,
      status: "approved",
      period,
    }).aggregate((agg) => ({ total: agg.sum("amount") }));
    return Math.max(0, allocation.monthlyLimit + (extra.total ?? 0) + (spent.total ?? 0));
  }
}
