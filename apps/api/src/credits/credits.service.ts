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
import type { Database, Executor, Tx } from "../db/client.ts";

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

    const allocation = await tx.allocations.findFirst({
      where: { walletId: wallet.id, personId: input.personId },
    });
    if (allocation) {
      const left = await this.remaining(tx, wallet.id, input.personId, allocation, now);
      if (left < input.amount) throw notEnough("This exceeds your credit allocation for the month");
    }
    await tx.ledgerEntries.create({
      data: {
        organizationId: input.organizationId,
        walletId: wallet.id,
        amount: -input.amount,
        kind: input.requestId ? "request" : "reservation",
        personId: input.personId,
        reservationId: input.reservationId,
        requestId: input.requestId,
      },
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
    await tx.ledgerEntries.create({
      data: {
        organizationId: input.organizationId,
        walletId: wallet.id,
        amount: input.amount,
        kind: input.requestId ? "request_refund" : "refund",
        personId: input.personId,
        reservationId: input.reservationId,
        requestId: input.requestId,
      },
    });
  }

  // ---- Wallet ----------------------------------------------------------------------------

  async wallet(organizationId: string, clientAccountId: string, actorId: string, now = new Date()) {
    const access = await this.access(organizationId, clientAccountId, actorId);
    return this.db.$transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, now);
      const allocation = await tx.allocations.findFirst({
        where: { walletId: wallet.id, personId: actorId },
      });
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
    return this.db.ledgerEntries.findMany({
      where: {
        walletId: wallet.id,
        ...(everything ? {} : { personId: actorId }),
        ...(options.before ? { createdAt: { lt: options.before } } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: options.limit,
    });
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
    return this.db.$transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, now);
      const balance = await this.balanceOf(tx, wallet.id);
      if (balance + input.amount < 0)
        throw new ConflictException("That would leave the wallet below zero");
      const entry = await tx.ledgerEntries.create({
        data: {
          organizationId,
          walletId: wallet.id,
          amount: input.amount,
          kind: "adjustment",
          note: input.note,
        },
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
    return this.db.$transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, null);
      const updated = await tx.wallets.update({
        where: { id: wallet.id },
        data: { monthlyRecharge: monthlyCredits },
      });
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
    return this.db.$transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, now);
      const memberRows = await tx.clientAccountMembers.findMany({
        where: { clientAccountId },
        select: { personId: true, role: true, person: { select: { name: true } } },
        orderBy: { person: { name: "asc" } },
      });
      const members = memberRows.map((m) => ({
        personId: m.personId,
        role: m.role,
        name: m.person.name,
      }));
      const rows = await tx.allocations.findMany({ where: { walletId: wallet.id } });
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
    const member = await this.db.clientAccountMembers.findFirst({
      where: { clientAccountId, personId },
      select: { role: true },
    });
    if (!member) throw new NotFoundException("Member not found");
    if (member.role === "owner") throw new BadRequestException("The Account Owner is not limited");

    return this.db.$transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, now);
      if (monthlyLimit === null) {
        await tx.allocations.deleteMany({ where: { walletId: wallet.id, personId } });
      } else {
        await tx.allocations.upsert({
          where: { walletId_personId: { walletId: wallet.id, personId } },
          create: { organizationId, walletId: wallet.id, personId, monthlyLimit },
          update: { monthlyLimit, updatedAt: now },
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
    return this.db.$transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, now);
      const request = await tx.creditRequests.create({
        data: {
          organizationId,
          walletId: wallet.id,
          personId,
          amount: input.amount,
          reason: input.reason ?? null,
        },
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
    return this.db.creditRequests.findMany({
      where: {
        walletId: wallet.id,
        ...(everything ? {} : { personId: actorId }),
        ...(status ? { status } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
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
      ? await this.db.creditRequests.findFirst({
          where: { id: requestId, walletId: wallet.id },
          select: { id: true },
        })
      : null;
    if (!found) throw new NotFoundException("Credit request not found");

    return this.db.$transaction(async (tx) => {
      // Only a pending request can be decided, and only once, however the calls race.
      const claimed = await tx.creditRequests.updateMany({
        where: { id: requestId, status: "pending" },
        data: {
          status: decision,
          decidedBy: actorId,
          decidedAt: now,
          period: decision === "approved" ? periodOf(now) : null,
        },
      });
      if (claimed.count === 0) throw new ConflictException("This request was already decided");
      const decided = await tx.creditRequests.findUniqueOrThrow({ where: { id: requestId } });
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
    const account = await this.db.clientAccounts.findFirst({
      where: { id: clientAccountId, organizationId },
      select: { id: true },
    });
    if (!account) throw new NotFoundException("Client account not found");
  }

  /** Who the actor is for this account. Strangers with no staff permission are refused. */
  private async access(
    organizationId: string,
    clientAccountId: string,
    actorId: string,
  ): Promise<Access> {
    await this.account(organizationId, clientAccountId);
    const member = await this.db.clientAccountMembers.findFirst({
      where: { clientAccountId, personId: actorId },
      select: { role: true },
    });
    const staff = await this.db.memberships.findFirst({
      where: { organizationId, personId: actorId },
      select: { role: { select: { permissions: true } } },
    });
    const canManage = Boolean(staff?.role.permissions.includes("credits.manage"));
    const canView = canManage || Boolean(staff?.role.permissions.includes("credits.view"));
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
    return executor.wallets.findFirst({ where: { organizationId, clientAccountId } });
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
    await tx.wallets.createMany({
      data: [{ organizationId, clientAccountId }],
      skipDuplicates: true,
    });
    const [wallet] = await tx.$queryRaw<{ id: string; monthlyRecharge: number }[]>`
      SELECT id, monthly_recharge AS "monthlyRecharge" FROM wallets
      WHERE organization_id = ${organizationId}::uuid AND client_account_id = ${clientAccountId}::uuid
      FOR UPDATE`;
    if (now && wallet!.monthlyRecharge > 0) {
      await tx.ledgerEntries.createMany({
        data: [
          {
            organizationId,
            walletId: wallet!.id,
            amount: wallet!.monthlyRecharge,
            kind: "recharge",
            period: periodOf(now),
          },
        ],
        skipDuplicates: true,
      });
    }
    return wallet!;
  }

  private async balanceOf(executor: Executor, walletId: string) {
    const { _sum } = await executor.ledgerEntries.aggregate({
      where: { walletId },
      _sum: { amount: true },
    });
    return _sum.amount ?? 0;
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
    const spent = await executor.ledgerEntries.aggregate({
      where: {
        walletId,
        personId,
        kind: { in: ["reservation", "refund", "request", "request_refund"] },
        createdAt: { gte: start, lt: end },
      },
      _sum: { amount: true },
    });
    const extra = await executor.creditRequests.aggregate({
      where: { walletId, personId, status: "approved", period },
      _sum: { amount: true },
    });
    return Math.max(
      0,
      allocation.monthlyLimit + (extra._sum.amount ?? 0) + (spent._sum.amount ?? 0),
    );
  }
}
