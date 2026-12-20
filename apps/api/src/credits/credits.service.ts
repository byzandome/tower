import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  allocations,
  clientAccountMembers,
  clientAccounts,
  creditRequests,
  ledgerEntries,
  memberships,
  people,
  roles,
  wallets,
} from "../db/schema/index.ts";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Executor = Database | Tx;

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

@Injectable()
export class CreditsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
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

    const [allocation] = await tx
      .select()
      .from(allocations)
      .where(and(eq(allocations.walletId, wallet.id), eq(allocations.personId, input.personId)));
    if (allocation) {
      const left = await this.remaining(tx, wallet.id, input.personId, allocation, now);
      if (left < input.amount) throw notEnough("This exceeds your credit allocation for the month");
    }
    await tx.insert(ledgerEntries).values({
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
    await tx.insert(ledgerEntries).values({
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
      const [allocation] = await tx
        .select()
        .from(allocations)
        .where(and(eq(allocations.walletId, wallet.id), eq(allocations.personId, actorId)));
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
    return this.db
      .select()
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.walletId, wallet.id),
          everything ? undefined : eq(ledgerEntries.personId, actorId),
          options.before ? lt(ledgerEntries.createdAt, options.before) : undefined,
        ),
      )
      .orderBy(desc(ledgerEntries.createdAt), desc(ledgerEntries.id))
      .limit(options.limit);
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
      const [entry] = await tx
        .insert(ledgerEntries)
        .values({
          organizationId,
          walletId: wallet.id,
          amount: input.amount,
          kind: "adjustment",
          note: input.note,
        })
        .returning();
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "wallet.adjusted",
        subject: { type: "wallet", id: wallet.id },
        metadata: { amount: input.amount, entryId: entry!.id },
      });
      return entry!;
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
      const [updated] = await tx
        .update(wallets)
        .set({ monthlyRecharge: monthlyCredits })
        .where(eq(wallets.id, wallet.id))
        .returning();
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "wallet.recharge_set",
        subject: { type: "wallet", id: wallet.id },
        metadata: { monthlyCredits },
      });
      return updated!;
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
      const members = await tx
        .select({
          personId: clientAccountMembers.personId,
          role: clientAccountMembers.role,
          name: people.name,
        })
        .from(clientAccountMembers)
        .innerJoin(people, eq(people.id, clientAccountMembers.personId))
        .where(eq(clientAccountMembers.clientAccountId, clientAccountId))
        .orderBy(asc(people.name));
      const rows = await tx.select().from(allocations).where(eq(allocations.walletId, wallet.id));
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
    const [member] = await this.db
      .select({ role: clientAccountMembers.role })
      .from(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.clientAccountId, clientAccountId),
          eq(clientAccountMembers.personId, personId),
        ),
      );
    if (!member) throw new NotFoundException("Member not found");
    if (member.role === "owner") throw new BadRequestException("The Account Owner is not limited");

    return this.db.transaction(async (tx) => {
      const wallet = await this.lockedWallet(tx, organizationId, clientAccountId, now);
      if (monthlyLimit === null) {
        await tx
          .delete(allocations)
          .where(and(eq(allocations.walletId, wallet.id), eq(allocations.personId, personId)));
      } else {
        await tx
          .insert(allocations)
          .values({ organizationId, walletId: wallet.id, personId, monthlyLimit })
          .onConflictDoUpdate({
            target: [allocations.walletId, allocations.personId],
            set: { monthlyLimit, updatedAt: now },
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
      const [request] = await tx
        .insert(creditRequests)
        .values({
          organizationId,
          walletId: wallet.id,
          personId,
          amount: input.amount,
          reason: input.reason ?? null,
        })
        .returning();
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId },
        action: "credit_request.created",
        subject: { type: "credit_request", id: request!.id },
        metadata: { amount: input.amount },
      });
      return request!;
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
    return this.db
      .select()
      .from(creditRequests)
      .where(
        and(
          eq(creditRequests.walletId, wallet.id),
          everything ? undefined : eq(creditRequests.personId, actorId),
          status ? eq(creditRequests.status, status) : undefined,
        ),
      )
      .orderBy(desc(creditRequests.createdAt));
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
    const [found] = wallet
      ? await this.db
          .select({ id: creditRequests.id })
          .from(creditRequests)
          .where(and(eq(creditRequests.id, requestId), eq(creditRequests.walletId, wallet.id)))
      : [];
    if (!found) throw new NotFoundException("Credit request not found");

    return this.db.transaction(async (tx) => {
      // Only a pending request can be decided, and only once, however the calls race.
      const [decided] = await tx
        .update(creditRequests)
        .set({
          status: decision,
          decidedBy: actorId,
          decidedAt: now,
          period: decision === "approved" ? periodOf(now) : null,
        })
        .where(and(eq(creditRequests.id, requestId), eq(creditRequests.status, "pending")))
        .returning();
      if (!decided) throw new ConflictException("This request was already decided");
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
    const [account] = await this.db
      .select({ id: clientAccounts.id })
      .from(clientAccounts)
      .where(
        and(
          eq(clientAccounts.id, clientAccountId),
          eq(clientAccounts.organizationId, organizationId),
        ),
      );
    if (!account) throw new NotFoundException("Client account not found");
  }

  /** Who the actor is for this account. Strangers with no staff permission are refused. */
  private async access(
    organizationId: string,
    clientAccountId: string,
    actorId: string,
  ): Promise<Access> {
    await this.account(organizationId, clientAccountId);
    const [member] = await this.db
      .select({ role: clientAccountMembers.role })
      .from(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.clientAccountId, clientAccountId),
          eq(clientAccountMembers.personId, actorId),
        ),
      );
    const [staff] = await this.db
      .select({ permissions: roles.permissions })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(
        and(eq(memberships.organizationId, organizationId), eq(memberships.personId, actorId)),
      );
    const canManage = Boolean(staff?.permissions.includes("credits.manage"));
    const canView = canManage || Boolean(staff?.permissions.includes("credits.view"));
    if (!member && !canView) throw new ForbiddenException();
    return {
      clientAccountId,
      owner: member?.role === "owner",
      member: Boolean(member),
      canView,
      canManage,
    };
  }

  private async walletOf(executor: Executor, organizationId: string, clientAccountId: string) {
    const [wallet] = await executor
      .select()
      .from(wallets)
      .where(
        and(
          eq(wallets.organizationId, organizationId),
          eq(wallets.clientAccountId, clientAccountId),
        ),
      );
    return wallet;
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
    await tx
      .insert(wallets)
      .values({ organizationId, clientAccountId })
      .onConflictDoNothing({ target: wallets.clientAccountId });
    const [wallet] = await tx
      .select()
      .from(wallets)
      .where(
        and(
          eq(wallets.organizationId, organizationId),
          eq(wallets.clientAccountId, clientAccountId),
        ),
      )
      .for("update");
    if (now && wallet!.monthlyRecharge > 0) {
      await tx
        .insert(ledgerEntries)
        .values({
          organizationId,
          walletId: wallet!.id,
          amount: wallet!.monthlyRecharge,
          kind: "recharge",
          period: periodOf(now),
        })
        .onConflictDoNothing();
    }
    return wallet!;
  }

  private async balanceOf(executor: Executor, walletId: string) {
    const [row] = await executor
      .select({ balance: sql<number>`coalesce(sum(${ledgerEntries.amount}), 0)::int` })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.walletId, walletId));
    return row!.balance;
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
    const [spent] = await executor
      .select({ net: sql<number>`coalesce(sum(${ledgerEntries.amount}), 0)::int` })
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.walletId, walletId),
          eq(ledgerEntries.personId, personId),
          inArray(ledgerEntries.kind, ["reservation", "refund", "request", "request_refund"]),
          gte(ledgerEntries.createdAt, start),
          lt(ledgerEntries.createdAt, end),
        ),
      );
    const [extra] = await executor
      .select({ total: sql<number>`coalesce(sum(${creditRequests.amount}), 0)::int` })
      .from(creditRequests)
      .where(
        and(
          eq(creditRequests.walletId, walletId),
          eq(creditRequests.personId, personId),
          eq(creditRequests.status, "approved"),
          eq(creditRequests.period, period),
        ),
      );
    return Math.max(0, allocation.monthlyLimit + extra!.total + spent!.net);
  }
}
