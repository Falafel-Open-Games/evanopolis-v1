import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { enqueueSettlement, loadState, saveState } from "../src/state.mjs";

test("persists cursor and deduplicates settlements by immutable evidence key", async () => {
  const directory = await mkdtemp(join(tmpdir(), "evanopolis-settlement-state-"));
  const path = join(directory, "state.json");
  const state = await loadState(path);
  const settlement = {
    idempotency_key: "match:hash",
    match_id: "match",
    evidence_sha256: "hash",
    instructions: []
  };
  enqueueSettlement(state, settlement);
  enqueueSettlement(state, settlement);
  state.cursor = "17";
  await saveState(path, state);
  const reloaded = await loadState(path);
  assert.equal(reloaded.cursor, "17");
  assert.equal(reloaded.pending.length, 1);
  assert.equal((await readFile(path, "utf8")).endsWith("\n"), true);
});
