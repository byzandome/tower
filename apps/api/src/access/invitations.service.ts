import type { Database, Models, Tx } from "../db/client.ts";
import { inject } from "@needle-di/core";
import { DB, ENV } from "../di.ts";
import { createHash, randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import type { Identity } from "../auth/access-tokens.ts";
import type { MemberRole } from "../db/enums.ts";
import type { Env } from "../config/env.ts";
import type { Scalars } from "@prisma/orm-postgres/components/runtime";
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
    const role = await this.db.orm.public.Roles.where({
      id: input.roleId,
      organizationId: input.organizationId,
    }).first();
    if (!role) throw new NotFoundException("Role not found in this organization");

    const organization = await this.db.orm.public.Organizations.whereUnique({
      id: input.organizationId,
    }).first();
    if (!organization) throw new NotFoundException("Organization not found");

    const existing = await this.db.orm.public.Memberships.where({
      organizationId: input.organizationId,
    })
      .where((r) => r.person.some({ email }))
      .select("id")
      .first();
    if (existing) throw new ConflictException("This person already belongs to the organization");

    const token = randomBytes(32).toString("base64url");
    const invitation = await this.db.transaction(async (tx) => {
      // A newer Invitation replaces any pending one for the same email and organization.
      await tx.orm.public.Invitations.where({
        organizationId: input.organizationId,
        email,
        acceptedAt: null,
        revokedAt: null,
      }).updateAndCount({ revokedAt: new Date() });

      const created = await tx.orm.public.Invitations.create({
        organizationId: input.organizationId,
        email,
        roleId: role.id,
        tokenHash: hashToken(token),
        invitedBy: input.invitedBy,
        expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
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
    /** `owner` makes them the Account Owner, unless the account has one by the time they accept. */
    memberRole?: MemberRole;
    /** From a private landlord to their lessee, which Staff do not get to know. */
    private?: boolean;
  }) {
    const email = normalizeEmail(input.email);
    const account = await this.db.orm.public.ClientAccounts.where({
      id: input.clientAccountId,
      organizationId: input.organizationId,
    }).first();
    if (!account) throw new NotFoundException("Client account not found");

    const existing = await this.db.orm.public.ClientAccountMembers.where({
      clientAccountId: account.id,
    })
      .where((r) => r.person.some({ email }))
      .select("id")
      .first();
    if (existing) throw new ConflictException("This person is already a member of the account");

    const token = randomBytes(32).toString("base64url");
    const invitation = await this.db.transaction(async (tx) => {
      await tx.orm.public.Invitations.where({
        clientAccountId: account.id,
        email,
        acceptedAt: null,
        revokedAt: null,
      }).updateAndCount({ revokedAt: new Date() });
      const created = await tx.orm.public.Invitations.create({
        organizationId: input.organizationId,
        clientAccountId: account.id,
        memberRole: input.memberRole ?? "member",
        email,
        tokenHash: hashToken(token),
        invitedBy: input.invitedBy,
        expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
      });
      await this.audit.record(tx, {
        organizationId: input.organizationId,
        actor: { kind: "person", personId: input.invitedBy },
        action: "invitation.created",
        subject: { type: "invitation", id: created.id },
        metadata: { clientAccountId: account.id },
        private: input.private,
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

  /** Accepts for the signed-in account, whose verified email must be the invited one. */
  async accept(identity: Identity, token: string) {
    if (!identity.emailVerified) throw new ForbiddenException("Verify your email first");
    return this.db.transaction(async (tx) => {
      const invitation = await this.findOpen(tx, token);
      if (identity.email !== invitation.email) {
        throw new ForbiddenException("This invitation was sent to a different email");
      }
      const personId = await this.personFor(tx, identity);
      await this.consume(tx, invitation, personId);
      return { personId, organizationId: invitation.organizationId };
    });
  }

  /** The Person of a Keycloak account, created the first time. An email never moves to another account. */
  private async personFor(tx: Tx, identity: Identity) {
    const { subject, email, name } = identity;
    const known = await tx.orm.public.People.whereUnique({ keycloakSub: subject })
      .select("id")
      .first();
    if (known) return known.id;
    const taken = await tx.orm.public.People.whereUnique({ email }).select("id").first();
    if (taken) throw new ConflictException("This email belongs to a Person with another account");
    const created = await tx.orm.public.People.create({ name, email, keycloakSub: subject });
    return created.id;
  }

  private async findOpen(tx: Tx, token: string) {
    const invitation = await tx.orm.public.Invitations.where({
      tokenHash: hashToken(token),
    }).first();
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

  private async consume(tx: Tx, invitation: Scalars<Models.public_Invitations>, personId: string) {
    // The conditional update makes acceptance single-use even under concurrent requests.
    const claimed = await tx.orm.public.Invitations.where({
      id: invitation.id,
      acceptedAt: null,
      revokedAt: null,
    }).updateAndCount({ acceptedAt: new Date() });
    if (claimed === 0) throw new BadRequestException("This invitation is invalid, used or expired");
    if (invitation.roleId) {
      await tx.orm.public.Memberships.createAndCount(
        [{ organizationId: invitation.organizationId, personId, roleId: invitation.roleId }],
        { onConflict: "skip" },
      );
    }
    if (invitation.clientAccountId) {
      const hasOwner = await tx.orm.public.ClientAccountMembers.where({
        clientAccountId: invitation.clientAccountId,
        role: "owner",
      })
        .select("id")
        .first();
      await tx.orm.public.ClientAccountMembers.createAndCount(
        [
          {
            organizationId: invitation.organizationId,
            clientAccountId: invitation.clientAccountId,
            personId,
            role: hasOwner ? "member" : invitation.memberRole,
          },
        ],
        { onConflict: "skip" },
      );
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
