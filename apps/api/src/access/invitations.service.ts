import { createHash, randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { hashPassword } from "better-auth/crypto";
import { and, eq, isNull } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import type { Env } from "../config/env.ts";
import { DB, ENV } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  accounts,
  clientAccountMembers,
  clientAccounts,
  invitations,
  memberships,
  organizations,
  people,
  roles,
} from "../db/schema/index.ts";
import { Messages } from "../messages/messages.ts";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const normalizeEmail = (email: string) => email.trim().toLowerCase();

@Injectable()
export class InvitationsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly messages: Messages,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
  ) {}

  /** Creates a single-use Invitation and emails the link. Returns no token: it only travels by email. */
  async invite(input: {
    organizationId: string;
    email: string;
    roleId: string;
    invitedBy: string | null;
  }) {
    const email = normalizeEmail(input.email);
    const [role] = await this.db
      .select()
      .from(roles)
      .where(and(eq(roles.id, input.roleId), eq(roles.organizationId, input.organizationId)));
    if (!role) throw new NotFoundException("Role not found in this organization");

    const [organization] = await this.db
      .select()
      .from(organizations)
      .where(eq(organizations.id, input.organizationId));
    if (!organization) throw new NotFoundException("Organization not found");

    const [existing] = await this.db
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(people, eq(people.id, memberships.personId))
      .where(and(eq(memberships.organizationId, input.organizationId), eq(people.email, email)));
    if (existing) throw new ConflictException("This person already belongs to the organization");

    const token = randomBytes(32).toString("base64url");
    const invitation = await this.db.transaction(async (tx) => {
      // A newer Invitation replaces any pending one for the same email and organization.
      await tx
        .update(invitations)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(invitations.organizationId, input.organizationId),
            eq(invitations.email, email),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        );

      const [created] = await tx
        .insert(invitations)
        .values({
          organizationId: input.organizationId,
          email,
          roleId: role.id,
          tokenHash: hashToken(token),
          invitedBy: input.invitedBy,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        })
        .returning();
      await this.audit.record(tx, {
        organizationId: input.organizationId,
        actor: input.invitedBy
          ? { kind: "person", personId: input.invitedBy }
          : { kind: "platform" },
        action: "invitation.created",
        subject: { type: "invitation", id: created!.id },
        metadata: { roleId: role.id },
      });
      return created!;
    });

    const link = `${this.env.appUrl}/invitations/accept?token=${token}`;
    await this.messages.sendEmail({
      kind: "invitation.organization",
      to: { email },
      organizationId: organization.id,
      data: { invitationId: invitation.id, organizationId: organization.id },
      params: { organization: organization.name, role: role.name, link, days: "7" },
    });
    return { id: invitation.id, email, expiresAt: invitation.expiresAt };
  }

  /**
   * Invites a Person to join a Client Account as a Member. The caller has already checked that
   * the inviter may do so (Account Owner or Organization administrator).
   */
  async inviteToClientAccount(input: {
    organizationId: string;
    clientAccountId: string;
    email: string;
    invitedBy: string;
  }) {
    const email = normalizeEmail(input.email);
    const [account] = await this.db
      .select()
      .from(clientAccounts)
      .where(
        and(
          eq(clientAccounts.id, input.clientAccountId),
          eq(clientAccounts.organizationId, input.organizationId),
        ),
      );
    if (!account) throw new NotFoundException("Client account not found");

    const [existing] = await this.db
      .select({ id: clientAccountMembers.id })
      .from(clientAccountMembers)
      .innerJoin(people, eq(people.id, clientAccountMembers.personId))
      .where(and(eq(clientAccountMembers.clientAccountId, account.id), eq(people.email, email)));
    if (existing) throw new ConflictException("This person is already a member of the account");

    const token = randomBytes(32).toString("base64url");
    const invitation = await this.db.transaction(async (tx) => {
      await tx
        .update(invitations)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(invitations.clientAccountId, account.id),
            eq(invitations.email, email),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        );
      const [created] = await tx
        .insert(invitations)
        .values({
          organizationId: input.organizationId,
          clientAccountId: account.id,
          email,
          tokenHash: hashToken(token),
          invitedBy: input.invitedBy,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        })
        .returning();
      await this.audit.record(tx, {
        organizationId: input.organizationId,
        actor: { kind: "person", personId: input.invitedBy },
        action: "invitation.created",
        subject: { type: "invitation", id: created!.id },
        metadata: { clientAccountId: account.id },
      });
      return created!;
    });

    const link = `${this.env.appUrl}/invitations/accept?token=${token}`;
    await this.messages.sendEmail({
      kind: "invitation.client_account",
      to: { email },
      organizationId: input.organizationId,
      data: { invitationId: invitation.id, organizationId: input.organizationId },
      params: { account: account.name, link, days: "7" },
    });
    return { id: invitation.id, email, expiresAt: invitation.expiresAt };
  }

  /** Accepts for someone with no account yet: creates the Person, verified because the email received the link. */
  async acceptAsNewPerson(input: { token: string; name: string; password: string }) {
    return this.db.transaction(async (tx) => {
      const invitation = await this.findOpen(tx, input.token);
      const [taken] = await tx
        .select({ id: people.id })
        .from(people)
        .where(eq(people.email, invitation.email));
      if (taken)
        throw new ConflictException("An account with this email already exists; sign in to accept");

      const [person] = await tx
        .insert(people)
        .values({ name: input.name.trim(), email: invitation.email, emailVerified: true })
        .returning();
      await tx.insert(accounts).values({
        accountId: person!.id,
        providerId: "credential",
        userId: person!.id,
        password: await hashPassword(input.password),
      });
      await this.consume(tx, invitation, person!.id);
      return { personId: person!.id, organizationId: invitation.organizationId };
    });
  }

  /** Accepts for a signed-in Person; the session email must be the invited email. */
  async acceptAsSignedIn(input: { token: string; personId: string; personEmail: string }) {
    return this.db.transaction(async (tx) => {
      const invitation = await this.findOpen(tx, input.token);
      if (normalizeEmail(input.personEmail) !== invitation.email) {
        throw new ForbiddenException("This invitation was sent to a different email");
      }
      await this.consume(tx, invitation, input.personId);
      return { personId: input.personId, organizationId: invitation.organizationId };
    });
  }

  private async findOpen(tx: Pick<Database, "select">, token: string) {
    const [invitation] = await tx
      .select()
      .from(invitations)
      .where(eq(invitations.tokenHash, hashToken(token)));
    if (
      !invitation ||
      invitation.acceptedAt ||
      invitation.revokedAt ||
      invitation.expiresAt < new Date()
    ) {
      throw new BadRequestException("This invitation is invalid, used or expired");
    }
    return invitation;
  }

  private async consume(
    tx: Pick<Database, "update" | "insert">,
    invitation: typeof invitations.$inferSelect,
    personId: string,
  ) {
    // The conditional update makes acceptance single-use even under concurrent requests.
    const claimed = await tx
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(
        and(
          eq(invitations.id, invitation.id),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      )
      .returning({ id: invitations.id });
    if (claimed.length === 0)
      throw new BadRequestException("This invitation is invalid, used or expired");
    if (invitation.roleId) {
      await tx
        .insert(memberships)
        .values({ organizationId: invitation.organizationId, personId, roleId: invitation.roleId })
        .onConflictDoNothing();
    }
    if (invitation.clientAccountId) {
      await tx
        .insert(clientAccountMembers)
        .values({
          organizationId: invitation.organizationId,
          clientAccountId: invitation.clientAccountId,
          personId,
        })
        .onConflictDoNothing();
    }
    await this.audit.record(tx, {
      organizationId: invitation.organizationId,
      actor: { kind: "person", personId },
      action: "invitation.accepted",
      subject: { type: "invitation", id: invitation.id },
      metadata: invitation.roleId
        ? { roleId: invitation.roleId }
        : { clientAccountId: invitation.clientAccountId },
    });
  }
}
