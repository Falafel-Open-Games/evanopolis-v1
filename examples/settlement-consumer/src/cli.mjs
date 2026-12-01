import { resolve } from "node:path";
import { consumeOnce } from "./consumer.mjs";

const dryRun = process.env.SETTLEMENT_DRY_RUN !== "false";
const config = {
  api_url: requiredEnv("EVANOPOLIS_SETTLEMENT_API_URL").replace(/\/$/, ""),
  api_token: requiredEnv("EVANOPOLIS_SETTLEMENT_API_TOKEN"),
  state_path: resolve(process.env.SETTLEMENT_STATE_PATH ?? "./settlement-consumer-state.json"),
  limit: positiveInteger(process.env.SETTLEMENT_DISCOVERY_LIMIT ?? "100"),
  dry_run: dryRun,
  destinations: {
    gameplay_referral_address: process.env.SETTLEMENT_GAMEPLAY_REFERRAL_ADDRESS,
    burn_address: process.env.SETTLEMENT_BURN_ADDRESS
  },
  executor: dryRun ? dryRunExecutor : httpExecutor
};

const state = await consumeOnce(config);
console.log(JSON.stringify({
  mode: dryRun ? "dry_run" : "http_executor",
  cursor: state.cursor,
  pending_settlements: state.pending.length,
  completed_instructions: state.completed_instruction_keys.length
}, null, 2));

async function dryRunExecutor(instruction) {
  console.log(JSON.stringify({ dry_run_transfer: instruction }));
}

async function httpExecutor(instruction) {
  const executorUrl = requiredEnv("SETTLEMENT_EXECUTOR_URL");
  const response = await fetch(executorUrl, {
    method: "POST",
    headers: {
      authorization: `Bearer ${requiredEnv("SETTLEMENT_EXECUTOR_TOKEN")}`,
      "content-type": "application/json",
      "idempotency-key": instruction.idempotency_key
    },
    body: JSON.stringify(instruction)
  });
  if (!response.ok) {
    throw new Error(`settlement_executor_${response.status}:${await response.text()}`);
  }
}

function requiredEnv(key) {
  const value = process.env[key]?.trim();
  if (value === undefined || value === "") {
    throw new Error(`missing_environment:${key}`);
  }
  return value;
}

function positiveInteger(value) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new Error("SETTLEMENT_DISCOVERY_LIMIT must be an integer from 1 to 100");
  }
  return parsed;
}
