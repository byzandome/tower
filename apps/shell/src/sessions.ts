import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { type Grant, SessionEnded, type Tokens } from "./oidc.ts";

interface Row {
  tokens: Buffer;
  fresh: boolean;
}

/**
 * Sessions live in PostgreSQL. The browser holds a random id and nothing else; the table holds its
 * hash and the tokens encrypted with a key derived from that id. So a copy of the database opens
 * no session, and there is no extra secret to keep.
 */
export class Sessions {
  readonly #pool: Pool;
  #ready?: Promise<void>;

  constructor(
    databaseUrl: string,
    private readonly refresh: (tokens: Tokens) => Promise<Grant>,
  ) {
    this.#pool = new Pool({ connectionString: databaseUrl, max: 10 });
    // An idle connection that drops must not end the process.
    this.#pool.on("error", (error) => console.error(`session database: ${error.message}`));
  }

  async create(grant: Grant) {
    await this.#prepare();
    const id = randomBytes(32).toString("base64url");
    await this.#pool.query("DELETE FROM shell.sessions WHERE expires_at < now()");
    await this.#pool.query(
      `INSERT INTO shell.sessions (id_hash, tokens, access_expires_at, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [hash(id), seal(id, grant.tokens), grant.accessExpiresAt, grant.expiresAt],
    );
    return id;
  }

  /** An access token that still works, or undefined when the session is over. */
  async accessToken(id: string): Promise<string | undefined> {
    await this.#prepare();
    const row = await this.#read(this.#pool, id);
    if (!row) return undefined;
    if (row.fresh) return open(id, row.tokens).access;
    return this.#renew(id);
  }

  /** Forgets the session and returns its id token, to sign out of Keycloak too. */
  async end(id: string): Promise<string | undefined> {
    await this.#prepare();
    const { rows } = await this.#pool.query<Row>(
      "DELETE FROM shell.sessions WHERE id_hash = $1 RETURNING tokens",
      [hash(id)],
    );
    return rows[0] && open(id, rows[0].tokens).id;
  }

  close() {
    return this.#pool.end();
  }

  /**
   * A refresh token works once, and one page makes several requests at a time. The row lock lets
   * the first one renew; the rest wait and find the new token, also between instances.
   */
  async #renew(id: string) {
    const connection = await this.#pool.connect();
    try {
      await connection.query("BEGIN");
      await connection.query("SET LOCAL lock_timeout = '20s'");
      const row = await this.#read(connection, id, "FOR UPDATE");
      let access = row?.fresh ? open(id, row.tokens).access : undefined;
      if (row && !access) {
        try {
          const grant = await this.refresh(open(id, row.tokens));
          await connection.query(
            `UPDATE shell.sessions SET tokens = $2, access_expires_at = $3, expires_at = $4
             WHERE id_hash = $1`,
            [hash(id), seal(id, grant.tokens), grant.accessExpiresAt, grant.expiresAt],
          );
          access = grant.tokens.access;
        } catch (error) {
          if (!(error instanceof SessionEnded)) throw error;
          await connection.query("DELETE FROM shell.sessions WHERE id_hash = $1", [hash(id)]);
        }
      }
      await connection.query("COMMIT");
      return access;
    } catch (error) {
      await connection.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
  }

  async #read(from: Pool | PoolClient, id: string, lock = "") {
    const { rows } = await from.query<Row>(
      `SELECT tokens, access_expires_at > now() + interval '30 seconds' AS fresh
       FROM shell.sessions WHERE id_hash = $1 AND expires_at > now() ${lock}`,
      [hash(id)],
    );
    return rows[0];
  }

  /** Its own schema, away from the API's tables and migrations. Losing it only signs people out. */
  #prepare() {
    return (this.#ready ??= this.#pool
      // One statement list runs as one transaction; the lock keeps two instances apart.
      .query(
        `SELECT pg_advisory_xact_lock(hashtext('tower-shell'));
         CREATE SCHEMA IF NOT EXISTS shell;
         CREATE TABLE IF NOT EXISTS shell.sessions (
           id_hash bytea PRIMARY KEY,
           tokens bytea NOT NULL,
           access_expires_at timestamptz NOT NULL,
           expires_at timestamptz NOT NULL
         );
         CREATE INDEX IF NOT EXISTS sessions_expires_at ON shell.sessions (expires_at);`,
      )
      .then(() => {})
      .catch((error: unknown) => {
        this.#ready = undefined;
        throw error;
      }));
  }
}

const hash = (id: string) => createHash("sha256").update(id).digest();
const key = (id: string) => Buffer.from(hkdfSync("sha256", id, "", "tower-shell tokens", 32));

function seal(id: string, tokens: Tokens) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(id), iv);
  const text = Buffer.concat([cipher.update(JSON.stringify(tokens), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), text]);
}

function open(id: string, sealed: Buffer): Tokens {
  const decipher = createDecipheriv("aes-256-gcm", key(id), sealed.subarray(0, 12));
  decipher.setAuthTag(sealed.subarray(12, 28));
  const text = Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
  return JSON.parse(text.toString("utf8")) as Tokens;
}
