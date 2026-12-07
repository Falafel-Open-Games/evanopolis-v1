import { Pool } from "pg";
import {
  PersistedMatchFormatVersion,
  type MatchJournalEntry,
  type MatchPersistence,
  type PersistedMatch,
  type SettlementIndexPage
} from "./match-persistence.js";

export class PostgresMatchPersistence<State> implements MatchPersistence<State> {
  private readonly pool: Pool;
  private initialized: Promise<void> | undefined;

  constructor(connection_string: string) {
    if (connection_string.trim() === "") {
      throw new Error("match database connection string is required");
    }
    this.pool = new Pool({ connectionString: connection_string });
  }

  async load(match_id: string): Promise<PersistedMatch<State> | undefined> {
    await this.ensureInitialized();
    const result = await this.pool.query<{ payload: PersistedMatch<State> }>(
      "SELECT payload FROM evanopolis_match_state WHERE match_id = $1",
      [match_id]
    );
    return result.rows[0]?.payload;
  }

  async loadActiveMatches(): Promise<readonly PersistedMatch<State>[]> {
    await this.ensureInitialized();
    const result = await this.pool.query<{ payload: PersistedMatch<State> }>(
      `SELECT payload
       FROM evanopolis_match_state
       WHERE payload->>'phase' = 'active'
         AND payload->'format_version' = to_jsonb($1::integer)`,
      [PersistedMatchFormatVersion]
    );
    return result.rows.map((row) => row.payload);
  }

  async loadJournal(match_id: string): Promise<readonly MatchJournalEntry[]> {
    await this.ensureInitialized();
    const result = await this.pool.query<{ payload: MatchJournalEntry }>(
      `SELECT payload
       FROM evanopolis_match_journal
       WHERE match_id = $1
       ORDER BY revision ASC`,
      [match_id]
    );
    return result.rows.map((row) => row.payload);
  }

  async listSettlements(after_cursor: string, limit: number): Promise<SettlementIndexPage> {
    await this.ensureInitialized();
    const result = await this.pool.query<{
      cursor: string;
      match_id: string;
      finalized_revision: number;
      finalized_at: Date;
    }>(
      `SELECT sequence::text AS cursor, match_id, finalized_revision, finalized_at
       FROM evanopolis_settlement_index
       WHERE sequence > $1::bigint
       ORDER BY sequence ASC
       LIMIT $2`,
      [after_cursor, limit + 1]
    );
    const has_more = result.rows.length > limit;
    const rows = result.rows.slice(0, limit);
    return {
      items: rows.map((row) => ({
        cursor: row.cursor,
        match_id: row.match_id,
        finalized_revision: row.finalized_revision,
        finalized_at: row.finalized_at.toISOString()
      })),
      next_cursor: rows.at(-1)?.cursor ?? after_cursor,
      has_more
    };
  }

  async save(match: PersistedMatch<State>, journal_entry?: MatchJournalEntry): Promise<void> {
    await this.ensureInitialized();
    if (journal_entry === undefined) {
      await this.pool.query(this.saveStateSql(), [match.match_id, match.revision, JSON.stringify(match)]);
      return;
    }
    if (journal_entry.match_id !== match.match_id || journal_entry.revision !== match.revision) {
      throw new Error("match_journal_identity_mismatch");
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const state_result = await client.query(
        this.saveStateSql(),
        [match.match_id, match.revision, JSON.stringify(match)]
      );
      if (state_result.rowCount !== 1) {
        throw new Error("stale_match_revision");
      }
      const journal_result = await client.query(
        `INSERT INTO evanopolis_match_journal (match_id, revision, occurred_at, payload)
         VALUES ($1, $2, $3::timestamptz, $4::jsonb)
         ON CONFLICT (match_id, revision) DO UPDATE
         SET payload = evanopolis_match_journal.payload
         WHERE evanopolis_match_journal.payload = EXCLUDED.payload
         RETURNING revision`,
        [
          journal_entry.match_id,
          journal_entry.revision,
          journal_entry.occurred_at,
          JSON.stringify(journal_entry)
        ]
      );
      if (journal_result.rowCount !== 1) {
        throw new Error("match_journal_revision_conflict");
      }
      if (journal_entry.events.some((event) => event.type === "game_ended")) {
        const settlement_result = await client.query(
          `INSERT INTO evanopolis_settlement_index (match_id, finalized_revision, finalized_at)
           VALUES ($1, $2, $3::timestamptz)
           ON CONFLICT (match_id) DO UPDATE
           SET match_id = evanopolis_settlement_index.match_id
           WHERE evanopolis_settlement_index.finalized_revision = EXCLUDED.finalized_revision
           RETURNING sequence`,
          [journal_entry.match_id, journal_entry.revision, journal_entry.occurred_at]
        );
        if (settlement_result.rowCount !== 1) {
          throw new Error("settlement_index_conflict");
        }
      }
      await client.query("COMMIT");
    } catch (error: unknown) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private saveStateSql(): string {
    return (
      `INSERT INTO evanopolis_match_state (match_id, revision, payload, updated_at)
       VALUES ($1, $2, $3::jsonb, NOW())
       ON CONFLICT (match_id) DO UPDATE
       SET revision = EXCLUDED.revision,
           payload = EXCLUDED.payload,
           updated_at = NOW()
       WHERE evanopolis_match_state.revision <= EXCLUDED.revision`
    );
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private ensureInitialized(): Promise<void> {
    this.initialized ??= this.initialize();
    return this.initialized;
  }

  private async initialize(): Promise<void> {
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS evanopolis_match_state (
         match_id TEXT PRIMARY KEY,
         revision INTEGER NOT NULL CHECK (revision >= 0),
         payload JSONB NOT NULL,
         updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
       )`
    );
    await this.pool.query(
      "CREATE INDEX IF NOT EXISTS evanopolis_match_state_updated_at_idx ON evanopolis_match_state (updated_at)"
    );
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS evanopolis_match_journal (
         match_id TEXT NOT NULL,
         revision INTEGER NOT NULL CHECK (revision > 0),
         occurred_at TIMESTAMPTZ NOT NULL,
         payload JSONB NOT NULL,
         PRIMARY KEY (match_id, revision)
       )`
    );
    await this.pool.query(
      "CREATE INDEX IF NOT EXISTS evanopolis_match_journal_occurred_at_idx ON evanopolis_match_journal (occurred_at)"
    );
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS evanopolis_settlement_index (
         sequence BIGSERIAL UNIQUE NOT NULL,
         match_id TEXT PRIMARY KEY,
         finalized_revision INTEGER NOT NULL CHECK (finalized_revision > 0),
         finalized_at TIMESTAMPTZ NOT NULL
       )`
    );
  }
}
