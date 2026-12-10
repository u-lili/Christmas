import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Pool, type PoolClient } from "pg";
import { ornamentSpacing, overlapsOrnament, type Placement, type PublicMessage } from "../tree-data";

type StoredMessage = PublicMessage & { passwordHash: string };
type PostgresMessage = Omit<PublicMessage, "createdAt"> & { createdAt: Date };
type NearbyPlacement = Placement & { id: string };
type MoveResult = PublicMessage | "missing" | "conflict";
type RateLimit = { id: string; limit: number };
type RateResult = { id: string; attempts: number; expires_at: string | number };

type MessageStore = {
  list(): Promise<PublicMessage[]>;
  insert(message: StoredMessage): Promise<boolean>;
  hashFor(id: string): Promise<string | undefined>;
  move(id: string, passwordHash: string, point: Placement): Promise<MoveResult>;
  remove(id: string, passwordHash: string): Promise<boolean>;
  rateLimit(keys: RateLimit[], now: number, window: number): Promise<RateResult[]>;
};

const messageColumns = 'id, name, message, type, color, thread_color AS "threadColor", x, y, created_at AS "createdAt"';
const insertColumns = "id, name, message, password_hash, type, color, thread_color, x, y, created_at";

function messageValues(message: StoredMessage) {
  return [message.id, message.name, message.message, message.passwordHash, message.type, message.color,
    message.threadColor, message.x, message.y, message.createdAt];
}

function searchBounds({ x, y }: Placement) {
  return [x - ornamentSpacing.x, x + ornamentSpacing.x, y - ornamentSpacing.y, y + ornamentSpacing.y];
}

function postgresPublicMessage(message: PostgresMessage): PublicMessage {
  return { ...message, createdAt: message.createdAt.toISOString() };
}

function createPostgresStore(connectionString: string): MessageStore {
  const pool = new Pool({ connectionString, max: 4, connectionTimeoutMillis: 5000 });
  pool.on("error", () => console.error("White Christmas: idle database connection failed."));

  async function placementTransaction<Result>(callback: (connection: PoolClient) => Promise<Result>) {
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      // Serialize placement checks against inserts, moves, and removals, while allowing tree reads.
      await connection.query("LOCK TABLE christmas_messages IN SHARE ROW EXCLUSIVE MODE");
      const result = await callback(connection);
      await connection.query("COMMIT");
      return result;
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }
  }

  async function nearby(connection: PoolClient, point: Placement) {
    const result = await connection.query<NearbyPlacement>(
      "SELECT id, x, y FROM christmas_messages WHERE x BETWEEN $1 AND $2 AND y BETWEEN $3 AND $4",
      searchBounds(point),
    );
    return result.rows;
  }

  return {
    async list() {
      const result = await pool.query<PostgresMessage>(
        `SELECT ${messageColumns} FROM christmas_messages ORDER BY created_at, id`,
      );
      return result.rows.map(postgresPublicMessage);
    },

    async insert(message) {
      return placementTransaction(async (connection) => {
        if (overlapsOrnament(message, await nearby(connection, message))) return false;
        await connection.query(
          `INSERT INTO christmas_messages (${insertColumns}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          messageValues(message),
        );
        return true;
      });
    },

    async hashFor(id) {
      const { rows } = await pool.query<{ password_hash: string }>(
        "SELECT password_hash FROM christmas_messages WHERE id = $1",
        [id],
      );
      return rows[0]?.password_hash;
    },

    async move(id, passwordHash, point) {
      return placementTransaction<MoveResult>(async (connection) => {
        const matching = await connection.query(
          "SELECT 1 FROM christmas_messages WHERE id = $1 AND password_hash = $2",
          [id, passwordHash],
        );
        if (!matching.rowCount) return "missing";
        const others = (await nearby(connection, point)).filter((item) => item.id !== id);
        if (overlapsOrnament(point, others)) return "conflict";
        const { rows } = await connection.query<PostgresMessage>(
          `UPDATE christmas_messages SET x = $1, y = $2 WHERE id = $3 RETURNING ${messageColumns}`,
          [point.x, point.y, id],
        );
        return postgresPublicMessage(rows[0]);
      });
    },

    async remove(id, passwordHash) {
      const { rowCount } = await pool.query(
        "DELETE FROM christmas_messages WHERE id = $1 AND password_hash = $2",
        [id, passwordHash],
      );
      return rowCount === 1;
    },

    async rateLimit(keys, now, window) {
      await pool.query("DELETE FROM christmas_rate_limits WHERE expires_at <= $1", [now]);
      const { rows } = await pool.query<RateResult>(`
        INSERT INTO christmas_rate_limits (id, attempts, expires_at)
        SELECT id, 1, $2 FROM unnest($1::text[]) AS input(id) ORDER BY id
        ON CONFLICT (id) DO UPDATE SET
          attempts = CASE WHEN christmas_rate_limits.expires_at <= $3
            THEN 1 ELSE christmas_rate_limits.attempts + 1 END,
          expires_at = CASE WHEN christmas_rate_limits.expires_at <= $3
            THEN EXCLUDED.expires_at ELSE christmas_rate_limits.expires_at END
        RETURNING id, attempts, expires_at
      `, [keys.map(({ id }) => id), now + window, now]);
      return rows;
    },
  };
}

function createSqliteStore(): MessageStore {
  // SQLite is created at runtime for local execution and is never a deployment asset.
  const path = resolve(/* turbopackIgnore: true */ process.cwd(), process.env.CHRISTMAS_DB_PATH || ".data/christmas.db");
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS christmas_messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      message TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      type TEXT NOT NULL,
      color TEXT NOT NULL,
      thread_color TEXT NOT NULL,
      x REAL NOT NULL CHECK (x BETWEEN 0 AND 1),
      y REAL NOT NULL CHECK (y BETWEEN 0 AND 1),
      created_at TEXT NOT NULL
    ) STRICT;

    CREATE INDEX IF NOT EXISTS christmas_messages_x_y_idx ON christmas_messages (x, y);
    CREATE INDEX IF NOT EXISTS christmas_messages_created_at_idx ON christmas_messages (created_at);

    CREATE TABLE IF NOT EXISTS christmas_rate_limits (
      id TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    ) STRICT;

    CREATE INDEX IF NOT EXISTS christmas_rate_limits_expires_at_idx ON christmas_rate_limits (expires_at);
  `);

  const list = db.prepare(`SELECT ${messageColumns} FROM christmas_messages ORDER BY created_at, id`);
  const nearby = db.prepare("SELECT id, x, y FROM christmas_messages WHERE x BETWEEN ? AND ? AND y BETWEEN ? AND ?");
  const insert = db.prepare(`INSERT INTO christmas_messages (${insertColumns}) VALUES (?,?,?,?,?,?,?,?,?,?)`);
  const hashFor = db.prepare("SELECT password_hash FROM christmas_messages WHERE id = ?");
  const updatePosition = db.prepare(`UPDATE christmas_messages SET x = ?, y = ? WHERE id = ? RETURNING ${messageColumns}`);
  const remove = db.prepare("DELETE FROM christmas_messages WHERE id = ? AND password_hash = ?");
  const expireLimits = db.prepare("DELETE FROM christmas_rate_limits WHERE expires_at <= ?");
  const incrementLimit = db.prepare(`
    INSERT INTO christmas_rate_limits (id, attempts, expires_at) VALUES (?, 1, ?)
    ON CONFLICT (id) DO UPDATE SET attempts = christmas_rate_limits.attempts + 1
    RETURNING id, attempts, expires_at
  `);

  function transaction<Result>(callback: () => Result) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = callback();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  return {
    async list() {
      return list.all() as PublicMessage[];
    },
    async insert(message) {
      return transaction(() => {
        const existing = nearby.all(...searchBounds(message)) as Placement[];
        if (overlapsOrnament(message, existing)) return false;
        insert.run(...messageValues(message));
        return true;
      });
    },
    async hashFor(id) {
      return hashFor.get(id)?.password_hash as string | undefined;
    },
    async move(id, passwordHash, point) {
      return transaction<MoveResult>(() => {
        if (hashFor.get(id)?.password_hash !== passwordHash) return "missing";
        const existing = nearby.all(...searchBounds(point)) as NearbyPlacement[];
        if (overlapsOrnament(point, existing.filter((item) => item.id !== id))) return "conflict";
        return updatePosition.get(point.x, point.y, id) as PublicMessage;
      });
    },
    async remove(id, passwordHash) {
      return remove.run(id, passwordHash).changes === 1;
    },
    async rateLimit(keys, now, window) {
      return transaction(() => {
        expireLimits.run(now);
        return keys.map(({ id }) => incrementLimit.get(id, now + window) as RateResult);
      });
    },
  };
}

const shared = globalThis as typeof globalThis & { christmasMessageStore?: MessageStore };

export function messageStore() {
  if (!shared.christmasMessageStore) {
    const connectionString = process.env.DATABASE_URL;
    if (connectionString) {
      shared.christmasMessageStore = createPostgresStore(connectionString);
    } else {
      if (process.env.VERCEL || process.env.VERCEL_ENV) throw new Error("DATABASE_URL is required on Vercel.");
      shared.christmasMessageStore = createSqliteStore();
    }
  }
  return shared.christmasMessageStore;
}
