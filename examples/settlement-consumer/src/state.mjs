import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export async function loadState(path) {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8"));
    if (
      parsed.schema_version !== 1
      || typeof parsed.cursor !== "string"
      || !Array.isArray(parsed.pending)
      || !Array.isArray(parsed.completed_instruction_keys)
    ) {
      throw new Error("invalid_settlement_consumer_state");
    }
    return parsed;
  } catch (error) {
    if (error.code === "ENOENT") {
      return {
        schema_version: 1,
        cursor: "0",
        pending: [],
        completed_instruction_keys: []
      };
    }
    throw error;
  }
}

export async function saveState(path, state) {
  await mkdir(dirname(path), { recursive: true });
  const temporaryPath = `${path}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  await rename(temporaryPath, path);
}

export function enqueueSettlement(state, settlement) {
  const alreadyKnown = state.pending.some(
    (candidate) => candidate.idempotency_key === settlement.idempotency_key
  );
  if (!alreadyKnown) {
    state.pending.push(settlement);
  }
}
