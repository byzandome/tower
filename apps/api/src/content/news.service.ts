import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  buildings,
  clientAccountBuildings,
  clientAccountMembers,
  clientAccounts,
  newsPosts,
  organizations,
} from "../db/schema/index.ts";
import { NotificationsService } from "../notifications/notifications.service.ts";

type Scope = { organizationId: string; actorId: string };

export interface NewsInput {
  title: string;
  body: string;
  buildingId?: string | null;
  pinned?: boolean;
}

@Injectable()
export class NewsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(scope: Scope, input: NewsInput) {
    await this.assertBuilding(scope.organizationId, input.buildingId ?? null);
    return this.db.transaction(async (tx) => {
      const [post] = await tx
        .insert(newsPosts)
        .values({
          organizationId: scope.organizationId,
          buildingId: input.buildingId ?? null,
          title: input.title,
          body: input.body,
          pinned: input.pinned ?? false,
          createdBy: scope.actorId,
        })
        .returning();
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "news.created",
        subject: { type: "news_post", id: post!.id },
      });
      return post!;
    });
  }

  async update(scope: Scope, postId: string, input: NewsInput) {
    const post = await this.find(scope.organizationId, postId);
    if (post.archivedAt) throw new ConflictException("An archived post cannot change");
    await this.assertBuilding(scope.organizationId, input.buildingId ?? null);
    // Once published, the audience is fixed: changing it would leave people who saw it unannounced.
    if (post.publishedAt && (input.buildingId ?? null) !== post.buildingId)
      throw new ConflictException("A published post keeps its building");
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(newsPosts)
        .set({
          buildingId: input.buildingId ?? null,
          title: input.title,
          body: input.body,
          pinned: input.pinned ?? post.pinned,
          updatedAt: new Date(),
        })
        .where(eq(newsPosts.id, postId))
        .returning();
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "news.updated",
        subject: { type: "news_post", id: postId },
      });
      return updated!;
    });
  }

  /** Publishes a draft once and tells every Member of the audience. */
  async publish(scope: Scope, postId: string, now = new Date()) {
    await this.find(scope.organizationId, postId);
    const published = await this.db.transaction(async (tx) => {
      const [post] = await tx
        .update(newsPosts)
        .set({ publishedAt: now, updatedAt: now })
        .where(
          and(
            eq(newsPosts.id, postId),
            isNull(newsPosts.publishedAt),
            isNull(newsPosts.archivedAt),
          ),
        )
        .returning();
      if (!post) throw new ConflictException("Only a draft can be published");
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "news.published",
        subject: { type: "news_post", id: postId },
      });
      return post;
    });
    const audience = await this.audience(scope.organizationId, published.buildingId);
    const { delivery } = await this.notifications.notify({
      organizationId: scope.organizationId,
      personIds: audience,
      kind: "news.published",
      data: {
        newsPostId: published.id,
        title: published.title,
        excerpt: published.body.slice(0, 200),
      },
    });
    void delivery;
    return { ...published, notified: audience.length };
  }

  async archive(scope: Scope, postId: string, now = new Date()) {
    await this.find(scope.organizationId, postId);
    return this.db.transaction(async (tx) => {
      const [post] = await tx
        .update(newsPosts)
        .set({ archivedAt: now, updatedAt: now })
        .where(and(eq(newsPosts.id, postId), isNull(newsPosts.archivedAt)))
        .returning();
      if (!post) throw new ConflictException("Already archived");
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "news.archived",
        subject: { type: "news_post", id: postId },
      });
      return post;
    });
  }

  /** Everything the Organization wrote, drafts included, for the people who manage content. */
  list(organizationId: string) {
    return this.db
      .select()
      .from(newsPosts)
      .where(eq(newsPosts.organizationId, organizationId))
      .orderBy(desc(newsPosts.createdAt));
  }

  /** What a Member reads: published posts for the buildings of their accounts, pinned first. */
  async forPerson(personId: string) {
    const links = await this.db
      .select({
        organizationId: clientAccounts.organizationId,
        buildingId: clientAccountBuildings.buildingId,
      })
      .from(clientAccountMembers)
      .innerJoin(clientAccounts, eq(clientAccounts.id, clientAccountMembers.clientAccountId))
      .leftJoin(
        clientAccountBuildings,
        eq(clientAccountBuildings.clientAccountId, clientAccounts.id),
      )
      .where(eq(clientAccountMembers.personId, personId));
    if (links.length === 0) return [];
    const orgIds = [...new Set(links.map((l) => l.organizationId))];
    const rows = await this.db
      .select({ post: newsPosts, organization: organizations.name })
      .from(newsPosts)
      .innerJoin(organizations, eq(organizations.id, newsPosts.organizationId))
      .where(
        and(
          inArray(newsPosts.organizationId, orgIds),
          isNotNull(newsPosts.publishedAt),
          isNull(newsPosts.archivedAt),
        ),
      )
      .orderBy(desc(newsPosts.pinned), desc(newsPosts.publishedAt));
    return rows
      .filter(
        ({ post }) =>
          post.buildingId === null ||
          links.some(
            (l) => l.organizationId === post.organizationId && l.buildingId === post.buildingId,
          ),
      )
      .map(({ post, organization }) => ({ ...post, organization }));
  }

  async get(scope: { organizationId: string }, postId: string) {
    return this.find(scope.organizationId, postId);
  }

  // ---- Helpers -------------------------------------------------------------------------

  /** The Members the post is for: those of accounts in the building, or of any account. */
  private async audience(organizationId: string, buildingId: string | null) {
    const rows = await this.db
      .selectDistinct({ personId: clientAccountMembers.personId })
      .from(clientAccountMembers)
      .innerJoin(clientAccounts, eq(clientAccounts.id, clientAccountMembers.clientAccountId))
      .leftJoin(
        clientAccountBuildings,
        eq(clientAccountBuildings.clientAccountId, clientAccounts.id),
      )
      .where(
        and(
          eq(clientAccounts.organizationId, organizationId),
          buildingId ? eq(clientAccountBuildings.buildingId, buildingId) : undefined,
        ),
      );
    return rows.map((r) => r.personId);
  }

  private async assertBuilding(organizationId: string, buildingId: string | null) {
    if (!buildingId) return;
    const [building] = await this.db
      .select({ id: buildings.id })
      .from(buildings)
      .where(and(eq(buildings.id, buildingId), eq(buildings.organizationId, organizationId)));
    if (!building) throw new NotFoundException("Building not found");
  }

  private async find(organizationId: string, postId: string) {
    const [post] = await this.db
      .select()
      .from(newsPosts)
      .where(and(eq(newsPosts.id, postId), eq(newsPosts.organizationId, organizationId)));
    if (!post) throw new NotFoundException("News post not found");
    return post;
  }
}
