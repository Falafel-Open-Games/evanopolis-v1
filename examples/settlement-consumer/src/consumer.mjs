import { buildTransferInstructions, validateSettlementEnvelope } from "./settlement.mjs";
import { enqueueSettlement, loadState, saveState } from "./state.mjs";

export async function consumeOnce(config) {
  const state = await loadState(config.state_path);
  let hasMore = true;
  while (hasMore) {
    const page = await apiJson(
      `${config.api_url}/v1/settlements?after=${encodeURIComponent(state.cursor)}&limit=${config.limit}`,
      config.api_token
    );
    if (
      !Array.isArray(page.items)
      || typeof page.next_cursor !== "string"
      || typeof page.has_more !== "boolean"
    ) {
      throw new Error("invalid_settlement_discovery_page");
    }

    for (const item of page.items) {
      if (typeof item.match_id !== "string" || typeof item.cursor !== "string") {
        throw new Error("invalid_settlement_discovery_item");
      }
      const envelope = await apiJson(
        `${config.api_url}/v1/settlements/${encodeURIComponent(item.match_id)}`,
        config.api_token
      );
      const validated = validateSettlementEnvelope(envelope);
      enqueueSettlement(state, {
        idempotency_key: validated.idempotency_key,
        match_id: validated.match_id,
        evidence_sha256: validated.evidence_sha256,
        instructions: buildTransferInstructions(validated, config.destinations)
      });
      await saveState(config.state_path, state);
    }

    if (page.has_more && page.next_cursor === state.cursor) {
      throw new Error("settlement_discovery_cursor_did_not_advance");
    }
    state.cursor = page.next_cursor;
    await saveState(config.state_path, state);
    hasMore = page.has_more;
  }
  await executePending(state, config);
  await saveState(config.state_path, state);
  return state;
}

async function executePending(state, config) {
  const completed = new Set(state.completed_instruction_keys);
  for (const settlement of state.pending) {
    for (const instruction of settlement.instructions) {
      if (completed.has(instruction.idempotency_key)) {
        continue;
      }
      await config.executor(instruction);
      if (!config.dry_run) {
        state.completed_instruction_keys.push(instruction.idempotency_key);
        completed.add(instruction.idempotency_key);
        await saveState(config.state_path, state);
      }
    }
  }
  if (!config.dry_run) {
    state.pending = state.pending.filter((settlement) =>
      settlement.instructions.some((instruction) => !completed.has(instruction.idempotency_key))
    );
  }
}

async function apiJson(url, token) {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` }
  });
  if (!response.ok) {
    throw new Error(`settlement_api_${response.status}:${await response.text()}`);
  }
  return response.json();
}
