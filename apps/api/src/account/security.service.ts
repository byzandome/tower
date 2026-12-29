import { inject } from "@needle-di/core";
import { AuditService } from "../audit/audit.service.ts";
import type { Identity } from "../auth/access-tokens.ts";
import { type Credential, KeycloakAccounts } from "../auth/keycloak-accounts.ts";
import type { Database } from "../db/client.ts";
import { DB } from "../di.ts";
import { BadRequestException, NotFoundException } from "../http/errors.ts";

const described = ({ id, userLabel, createdDate }: Credential) => ({
  id,
  name: userLabel || null,
  createdAt: createdDate ? new Date(createdDate) : null,
});

/** How a Person signs in and where they are signed in, as Keycloak holds it (ADR 0027). */
export class SecurityService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
    private readonly accounts: KeycloakAccounts = inject(KeycloakAccounts),
  ) {}

  async overview({ subject, sessionId }: Identity) {
    const [credentials, sessions] = await Promise.all([
      this.accounts.credentials(subject),
      this.accounts.sessions(subject),
    ]);
    const of = (type: string) => credentials.filter((c) => c.type === type).map(described);
    return {
      password: of("password")[0] ?? null,
      passkeys: of("webauthn-passwordless"),
      /** Second factors: authenticator apps and security keys. */
      secondFactors: [...of("otp"), ...of("webauthn")],
      sessions: sessions
        .map((s) => ({
          id: s.id,
          address: s.ipAddress ?? null,
          startedAt: new Date(s.start),
          lastSeenAt: new Date(s.lastAccess),
          current: s.id === sessionId,
        }))
        .toSorted((a, b) => Number(b.current) - Number(a.current) || +b.lastSeenAt - +a.lastSeenAt),
    };
  }

  /** Signs out one other session. Signing out of this one is the normal sign-out. */
  async endSession(personId: string, identity: Identity, sessionId: string) {
    if (sessionId === identity.sessionId)
      throw new BadRequestException("Use sign out to end this session");
    const own = await this.accounts.sessions(identity.subject);
    if (!own.some((s) => s.id === sessionId)) throw new NotFoundException("Session not found");
    await this.accounts.endSession(sessionId);
    await this.record(personId, 1);
  }

  async endOtherSessions(personId: string, identity: Identity) {
    const own = await this.accounts.sessions(identity.subject);
    const others = own.filter((s) => s.id !== identity.sessionId);
    await Promise.all(others.map((s) => this.accounts.endSession(s.id)));
    if (others.length > 0) await this.record(personId, others.length);
  }

  private async record(personId: string, sessions: number) {
    await this.audit.record(this.db, {
      organizationId: null,
      actor: { kind: "person", personId },
      action: "person.sessions_ended",
      subject: { type: "person", id: personId },
      metadata: { sessions },
    });
  }
}
