import { inject } from "@needle-di/core";
import { DB, ENV } from "../di.ts";
import { createHash, randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "../http/errors.ts";
import { hashPassword } from "better-auth/crypto";
import { AuditService } from "../audit/audit.service.ts";
import type { Env } from "../config/env.ts";
import type { Database, Tx } from "../db/client.ts";
import type { Invitations } from "../db/generated/client.ts";
import { Messages } from "../messages/messages.ts";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const normalizeEmail = (email: string) => email.trim().toLowerCase();

export class InvitationsService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly messages: Messages = inject(Messages),
    private readonly env: Env = inject(ENV),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  /** Creates a single-use Invitation and emails the link. Returns no token: it only travels by email. */
  async invite(input: {
    organizationId: string;
    email: string;
    roleId: string;
    invitedBy: string | null;
  }) {
    const email = normalizeEmail(input.email);
    const role = await this.db.roles.findFirst({
      where: { id: input.roleId, organizationId: input.organizationId },
    });
    if (!role) throw new NotFoundException("Role not found in this organization");

    const organization = await this.db.organizations.findUnique({
      where: { id: input.organizationId },
    });
    if (!organization) throw new NotFoundException("Organization not found");

    const existing = await this.db.memberships.findFirst({
      where: { organizationId: input.organizationId, person: { email } },
      select: { id: true },
    });
    if (existing) throw new ConflictException("This person already belongs to the organization");

    const token = randomBytes(32).toString("base64url");
    const invitation = await this.db.$transaction(async (tx) => {
      // A newer Invitation replaces any pending one for the same email and organization.
      await tx.invitations.updateMany({
        where: {
          organizationId: input.organizationId,
          email,
          acceptedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      const created = await tx.invitations.create({
        data: {
          organizationId: input.organizationId,
          email,
          roleId: role.id,
          tokenHash: hashToken(token),
          invitedBy: input.invitedBy,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        },
      });
      await this.audit.record(tx, {
        organizationId: input.organizationId,
        actor: input.invitedBy
          ? { kind: "person", personId: input.invitedBy }
          : { kind: "platform" },
        action: "invitation.created",
        subject: { type: "invitation", id: created.id },
        metadata: { roleId: role.id },
      });
      return created;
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
    const account = await this.db.clientAccounts.findFirst({
      where: { id: input.clientAccountId, organizationId: input.organizationId },
    });
    if (!account) throw new NotFoundException("Client account not found");

    const existing = await this.db.clientAccountMembers.findFirst({
      where: { clientAccountId: account.id, person: { email } },
      select: { id: true },
    });
    if (existing) throw new ConflictException("This person is already a member of the account");

    const token = randomBytes(32).toString("base64url");
    const invitation = await this.db.$transaction(async (tx) => {
      await tx.invitations.updateMany({
        where: { clientAccountId: account.id, email, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const created = await tx.invitations.create({
        data: {
          organizationId: input.organizationId,
          clientAccountId: account.id,
          email,
          tokenHash: hashToken(token),
          invitedBy: input.invitedBy,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        },
      });
      await this.audit.record(tx, {
        organizationId: input.organizationId,
        actor: { kind: "person", personId: input.invitedBy },
        action: "invitation.created",
        subject: { type: "invitation", id: created.id },
        metadata: { clientAccountId: account.id },
      });
      return created;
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
    return this.db.$transaction(async (tx) => {
      const invitation = await this.findOpen(tx, input.token);
      const taken = await tx.people.findUnique({
        where: { email: invitation.email },
        select: { id: true },
      });
      if (taken)
        throw new ConflictException("An account with this email already exists; sign in to accept");

      const person = await tx.people.create({
        data: { name: input.name.trim(), email: invitation.email, emailVerified: true },
      });
      await tx.accounts.create({
        data: {
          accountId: person.id,
          providerId: "credential",
          userId: person.id,
          password: await hashPassword(input.password),
        },
      });
      await this.consume(tx, invitation, person.id);
      return { personId: person.id, organizationId: invitation.organizationId };
    });
  }

  /** Accepts for a signed-in Person; the session email must be the invited email. */
  async acceptAsSignedIn(input: { token: string; personId: string; personEmail: string }) {
    return this.db.$transaction(async (tx) => {
      const invitation = await this.findOpen(tx, input.token);
      if (normalizeEmail(input.personEmail) !== invitation.email) {
        throw new ForbiddenException("This invitation was sent to a different email");
      }
      await this.consume(tx, invitation, input.personId);
      return { personId: input.personId, organizationId: invitation.organizationId };
    });
  }

  private async findOpen(tx: Tx, token: string) {
    const invitation = await tx.invitations.findFirst({ where: { tokenHash: hashToken(token) } });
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

  private async consume(tx: Tx, invitation: Invitations, personId: string) {
    // The conditional update makes acceptance single-use even under concurrent requests.
    const claimed = await tx.invitations.updateMany({
      where: { id: invitation.id, acceptedAt: null, revokedAt: null },
      data: { acceptedAt: new Date() },
    });
    if (claimed.count === 0)
      throw new BadRequestException("This invitation is invalid, used or expired");
    if (invitation.roleId) {
      await tx.memberships.createMany({
        data: [{ organizationId: invitation.organizationId, personId, roleId: invitation.roleId }],
        skipDuplicates: true,
      });
    }
    if (invitation.clientAccountId) {
      await tx.clientAccountMembers.createMany({
        data: [
          {
            organizationId: invitation.organizationId,
            clientAccountId: invitation.clientAccountId,
            personId,
          },
        ],
        skipDuplicates: true,
      });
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
