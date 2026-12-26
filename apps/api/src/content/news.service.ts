import { type Database, mustExist } from "../db/client.ts";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { ConflictException, NotFoundException } from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import { NotificationsService } from "../notifications/notifications.service.ts";

type Scope = { organizationId: string; actorId: string };

export interface NewsInput {
  title: string;
  body: string;
  buildingId?: string | null;
  pinned?: boolean;
}

export class NewsService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
    private readonly notifications: NotificationsService = inject(NotificationsService),
  ) {}

  async create(scope: Scope, input: NewsInput) {
    await this.assertBuilding(scope.organizationId, input.buildingId ?? null);
    return this.db.transaction(async (tx) => {
      const post = await tx.orm.public.NewsPosts.create({
        organizationId: scope.organizationId,
        buildingId: input.buildingId ?? null,
        title: input.title,
        body: input.body,
        pinned: input.pinned ?? false,
        createdBy: scope.actorId,
      });
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "news.created",
        subject: { type: "news_post", id: post.id },
      });
      return post;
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
      const updated = mustExist(
        await tx.orm.public.NewsPosts.where({ id: postId }).updateFirst({
          buildingId: input.buildingId ?? null,
          title: input.title,
          body: input.body,
          pinned: input.pinned ?? post.pinned,
          updatedAt: new Date(),
        }),
      );
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "news.updated",
        subject: { type: "news_post", id: postId },
      });
      return updated;
    });
  }

  /** Publishes a draft once and tells every Member of the audience. */
  async publish(scope: Scope, postId: string, now = new Date()) {
    await this.find(scope.organizationId, postId);
    const published = await this.db.transaction(async (tx) => {
      const claimed = await tx.orm.public.NewsPosts.where({
        id: postId,
        publishedAt: null,
        archivedAt: null,
      }).updateAndCount({ publishedAt: now, updatedAt: now });
      if (claimed === 0) throw new ConflictException("Only a draft can be published");
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "news.published",
        subject: { type: "news_post", id: postId },
      });
      return tx.orm.public.NewsPosts.whereUnique({ id: postId }).firstOrThrow();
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
      const claimed = await tx.orm.public.NewsPosts.where({
        id: postId,
        archivedAt: null,
      }).updateAndCount({ archivedAt: now, updatedAt: now });
      if (claimed === 0) throw new ConflictException("Already archived");
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "news.archived",
        subject: { type: "news_post", id: postId },
      });
      return tx.orm.public.NewsPosts.whereUnique({ id: postId }).firstOrThrow();
    });
  }

  /** Everything the Organization wrote, drafts included, for the people who manage content. */
  list(organizationId: string) {
    return this.db.orm.public.NewsPosts.where({ organizationId })
      .orderBy((r) => r.createdAt.desc())
      .all();
  }

  /** What a Member reads: published posts for the buildings of their accounts, pinned first. */
  async forPerson(personId: string) {
    const memberships = await this.db.orm.public.ClientAccountMembers.where({ personId })
      .include("clientAccount", (r) =>
        r.select("organizationId").include("clientAccountBuildings", (r) => r.select("buildingId")),
      )
      .all();
    if (memberships.length === 0) return [];
    const links = memberships.flatMap(({ clientAccount }) =>
      clientAccount!.clientAccountBuildings.map((b) => ({
        organizationId: clientAccount!.organizationId,
        buildingId: b.buildingId,
      })),
    );
    const orgIds = [...new Set(memberships.map((m) => m.clientAccount!.organizationId))];
    const rows = await this.db.orm.public.NewsPosts.where({ archivedAt: null })
      .where((r) => r.organizationId.in(orgIds))
      .where((r) => r.publishedAt.isNotNull())
      .include("organization", (r) => r.select("name"))
      .orderBy((r) => r.publishedAt.desc())
      .all();
    // Pinned first, by hand: the ORM cannot order by a boolean. The sort keeps the date order.
    return rows
      .sort((a, b) => Number(b.pinned) - Number(a.pinned))
      .filter(
        (post) =>
          post.buildingId === null ||
          links.some(
            (l) => l.organizationId === post.organizationId && l.buildingId === post.buildingId,
          ),
      )
      .map(({ organization, ...post }) => ({ ...post, organization: organization!.name }));
  }

  async get(scope: { organizationId: string }, postId: string) {
    return this.find(scope.organizationId, postId);
  }

  // ---- Helpers -------------------------------------------------------------------------

  /** The Members the post is for: those of accounts in the building, or of any account. */
  private async audience(organizationId: string, buildingId: string | null) {
    const rows = await this.db.orm.public.ClientAccountMembers.where({ organizationId })
      .with(
        (q) =>
          buildingId &&
          q.where((r) =>
            r.clientAccount.some((account) => account.clientAccountBuildings.some({ buildingId })),
          ),
      )
      .select("personId")
      .distinct("personId")
      .all();
    return rows.map((r) => r.personId);
  }

  private async assertBuilding(organizationId: string, buildingId: string | null) {
    if (!buildingId) return;
    const building = await this.db.orm.public.Buildings.where({ id: buildingId, organizationId })
      .select("id")
      .first();
    if (!building) throw new NotFoundException("Building not found");
  }

  private async find(organizationId: string, postId: string) {
    const post = await this.db.orm.public.NewsPosts.where({ id: postId, organizationId }).first();
    if (!post) throw new NotFoundException("News post not found");
    return post;
  }
}
