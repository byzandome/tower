import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  type AccessRequestStatus,
  accessRequests,
  buildings,
  clientAccountBuildings,
} from "../db/schema/index.ts";
import { InvitationsService } from "./invitations.service.ts";

const normalizeEmail = (email: string) => email.trim().toLowerCase();

@Injectable()
export class AccessRequestsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly invitations: InvitationsService,
  ) {}

  /**
   * Public. Answers the same whether or not the Building exists or a request is already open,
   * so the endpoint cannot be used to probe Buildings or emails.
   */
  async submit(input: { buildingId: string; name: string; email: string; message?: string }) {
    const [building] = await this.db
      .select({ id: buildings.id, organizationId: buildings.organizationId })
      .from(buildings)
      .where(eq(buildings.id, input.buildingId));
    if (!building) return;
    await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(accessRequests)
        .values({
          organizationId: building.organizationId,
          buildingId: building.id,
          name: input.name.trim(),
          email: normalizeEmail(input.email),
          message: input.message?.trim() || null,
        })
        .onConflictDoNothing()
        .returning({ id: accessRequests.id });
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
    return this.db
      .select()
      .from(accessRequests)
      .where(
        and(
          eq(accessRequests.organizationId, organizationId),
          status ? eq(accessRequests.status, status) : undefined,
        ),
      )
      .orderBy(desc(accessRequests.createdAt));
  }

  /** Approving sends the Invitation to join the chosen Client Account; the Person is created on acceptance. */
  async approve(
    scope: { organizationId: string; actorId: string },
    requestId: string,
    clientAccountId: string,
  ) {
    const request = await this.findPending(scope.organizationId, requestId);
    const [link] = await this.db
      .select()
      .from(clientAccountBuildings)
      .where(
        and(
          eq(clientAccountBuildings.clientAccountId, clientAccountId),
          eq(clientAccountBuildings.buildingId, request.buildingId),
          eq(clientAccountBuildings.organizationId, scope.organizationId),
        ),
      );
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
      const claimed = await tx
        .update(accessRequests)
        .set({ status, decidedBy: scope.actorId, decidedAt: new Date() })
        .where(and(eq(accessRequests.id, requestId), eq(accessRequests.status, "pending")))
        .returning({ id: accessRequests.id });
      if (claimed.length === 0) throw new ConflictException("The request was already decided");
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
    const [request] = await this.db
      .select()
      .from(accessRequests)
      .where(
        and(eq(accessRequests.id, requestId), eq(accessRequests.organizationId, organizationId)),
      );
    if (!request) throw new NotFoundException("Access request not found");
    if (request.status !== "pending")
      throw new ConflictException("The request was already decided");
    return request;
  }
}
