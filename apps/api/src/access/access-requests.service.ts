import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { ConflictException, NotFoundException, BadRequestException } from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import { type Database, optionalText } from "../db/client.ts";
import type { AccessRequestStatus } from "../db/enums.ts";
import { InvitationsService } from "./invitations.service.ts";

const normalizeEmail = (email: string) => email.trim().toLowerCase();

export class AccessRequestsService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
    private readonly invitations: InvitationsService = inject(InvitationsService),
  ) {}

  /**
   * Public. Answers the same whether or not the Building exists or a request is already open,
   * so the endpoint cannot be used to probe Buildings or emails.
   */
  async submit(input: { buildingId: string; name: string; email: string; message?: string }) {
    const building = await this.db.orm.public.Buildings.whereUnique({ id: input.buildingId })
      .select("id", "organizationId")
      .first();
    if (!building) return;
    await this.db.transaction(async (tx) => {
      // A raw INSERT: a duplicate pending request is skipped by the unique index, without
      // failing the transaction the way a thrown error would.
      const insert = tx.raw.sql`
        INSERT INTO access_requests (organization_id, building_id, name, email, message)
        VALUES (${building.organizationId}::uuid, ${building.id}::uuid, ${input.name.trim()},
                ${normalizeEmail(input.email)}, ${optionalText(input.message?.trim() || null)})
        ON CONFLICT DO NOTHING
        RETURNING id`
        .returnsRow({ id: "pg/uuid@1" })
        .build();
      const [created] = await tx.query(insert);
      if (!created) return;
      await this.audit.record(tx, {
        organizationId: building.organizationId,
        actor: { kind: "anonymous" },
        action: "access_request.submitted",
        subject: { type: "access_request", id: created.id },
        metadata: { buildingId: building.id },
      });
    });
  }

  list(organizationId: string, status?: AccessRequestStatus) {
    return this.db.orm.public.AccessRequests.where({ organizationId })
      .with((q) => status && q.where({ status }))
      .orderBy((r) => r.createdAt.desc())
      .all();
  }

  /** Approving sends the Invitation to join the chosen Client Account; the Person is created on acceptance. */
  async approve(
    scope: { organizationId: string; actorId: string },
    requestId: string,
    clientAccountId: string,
  ) {
    const request = await this.findPending(scope.organizationId, requestId);
    const link = await this.db.orm.public.ClientAccountBuildings.where({
      clientAccountId,
      buildingId: request.buildingId,
      organizationId: scope.organizationId,
    }).first();
    if (!link)
      throw new BadRequestException(
        "The client account does not consume services in that building",
      );

    await this.invitations.inviteToClientAccount({
      organizationId: scope.organizationId,
      clientAccountId,
      email: request.email,
      invitedBy: scope.actorId,
    });
    await this.decide(scope, request.id, "approved", { clientAccountId });
  }

  async reject(scope: { organizationId: string; actorId: string }, requestId: string) {
    const request = await this.findPending(scope.organizationId, requestId);
    await this.decide(scope, request.id, "rejected", {});
  }

  private async decide(
    scope: { organizationId: string; actorId: string },
    requestId: string,
    status: "approved" | "rejected",
    metadata: Record<string, unknown>,
  ) {
    await this.db.transaction(async (tx) => {
      // The conditional update makes a decision final even under concurrent requests.
      const claimed = await tx.orm.public.AccessRequests.where({
        id: requestId,
        status: "pending",
      }).updateAndCount({ status, decidedBy: scope.actorId, decidedAt: new Date() });
      if (claimed === 0) throw new ConflictException("The request was already decided");
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: `access_request.${status}`,
        subject: { type: "access_request", id: requestId },
        metadata,
      });
    });
  }

  private async findPending(organizationId: string, requestId: string) {
    const request = await this.db.orm.public.AccessRequests.where({
      id: requestId,
      organizationId,
    }).first();
    if (!request) throw new NotFoundException("Access request not found");
    if (request.status !== "pending")
      throw new ConflictException("The request was already decided");
    return request;
  }
}
