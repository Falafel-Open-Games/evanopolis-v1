import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Pool } from "pg";
import type { PersistedMatch } from "../../src/multiplayer-core/match-persistence.js";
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
    await persistence.save(revision_one);
    assert.deepEqual(await persistence.load(match_id), revision_one);

    await persistence.save(revision_two);
    await persistence.save({ ...revision_one, state: { marker: "stale-write" } });
    assert.deepEqual(await persistence.load(match_id), revision_two);
  } finally {
    await persistence.close();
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
