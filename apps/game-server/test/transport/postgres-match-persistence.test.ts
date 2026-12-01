import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Pool } from "pg";
import type {
  MatchJournalEntry,
  PersistedMatch
} from "../../src/multiplayer-core/match-persistence.js";
import { PostgresMatchPersistence } from "../../src/multiplayer-core/postgres-match-persistence.js";

const database_url = process.env.EVANOPOLIS_TEST_DATABASE_URL?.trim();

test("PostgreSQL persists the latest authoritative match revision", {
  skip: database_url === undefined || database_url === ""
}, async () => {
  assert.ok(database_url !== undefined && database_url !== "");
  const persistence = new PostgresMatchPersistence<{ marker: string }>(database_url);
  const cleanup_pool = new Pool({ connectionString: database_url });
  const match_id = `postgres-persistence-${randomUUID()}`;
  const revision_one = persistedMatch(match_id, 1, "revision-one");
  const revision_two = persistedMatch(match_id, 2, "revision-two");

  try {
    assert.equal(await persistence.load(match_id), undefined);
    const first_entry = journalEntry(match_id, 1, "seat_joined");
    await persistence.save(revision_one, first_entry);
    assert.deepEqual(await persistence.load(match_id), revision_one);
    assert.deepEqual(await persistence.loadJournal(match_id), [first_entry]);

    const second_entry = journalEntry(match_id, 2, "player_command");
    await persistence.save(revision_two, second_entry);
    await persistence.save({ ...revision_one, state: { marker: "stale-write" } });
    assert.deepEqual(await persistence.load(match_id), revision_two);
    assert.deepEqual(await persistence.loadJournal(match_id), [first_entry, second_entry]);

    await assert.rejects(
      persistence.save(revision_two, { ...second_entry, state_sha256: "f".repeat(64) }),
      /match_journal_revision_conflict/
    );
    assert.deepEqual(await persistence.load(match_id), revision_two);
    assert.deepEqual(await persistence.loadJournal(match_id), [first_entry, second_entry]);
  } finally {
    await persistence.close();
    await cleanup_pool.query("DELETE FROM evanopolis_match_journal WHERE match_id = $1", [match_id]);
    await cleanup_pool.query("DELETE FROM evanopolis_match_state WHERE match_id = $1", [match_id]);
    await cleanup_pool.end();
  }
});

function persistedMatch(
  match_id: string,
  revision: number,
  marker: string
): PersistedMatch<{ marker: string }> {
  return {
    format_version: 6,
    match_id,
    join_mode: "paid_room",
    player_count: 2,
    phase: "active",
    revision,
    state: { marker },
    players: [],
    spectators: [],
    recent_events: [],
    turn_deadline_at: "2026-12-01T12:00:00.000Z"
  };
}

function journalEntry(
  match_id: string,
  revision: number,
  source: "seat_joined" | "player_command"
): MatchJournalEntry {
  return {
    schema_version: 1,
    match_id,
    revision,
    occurred_at: `2026-12-01T12:00:0${revision}.000Z`,
    server_build_version: "test-build",
    source,
    actor_player_id: "player_1",
    action: { type: source },
    events: [],
    state_sha256: String(revision).repeat(64)
  };
}
