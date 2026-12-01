import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { buildTransferInstructions, validateSettlementEnvelope } from "../src/settlement.mjs";

const PLAYER_A = "0x1111111111111111111111111111111111111111";
const PLAYER_B = "0x2222222222222222222222222222222222222222";
const REFERRAL = "0x3333333333333333333333333333333333333333";
const BURN = "0x4444444444444444444444444444444444444444";

test("validates conservation and builds only obligations still due", () => {
  const envelope = fixtureEnvelope();
  const validated = validateSettlementEnvelope(envelope);
  const instructions = buildTransferInstructions(validated, {
    gameplay_referral_address: REFERRAL,
    burn_address: BURN
  });
  assert.equal(validated.idempotency_key, `match-1:${envelope.evidence_sha256}`);
  assert.deepEqual(instructions.map((value) => value.kind), [
    "player_settlement", "player_settlement", "gameplay_referral", "burn"
  ]);
  assert.deepEqual(instructions.map((value) => value.amount_micro), [
    117_600, 19_600, 44_100, 14_700
  ]);
  assert.equal(instructions.some((value) => value.amount_micro === 4_000), false);
  assert.equal(instructions[0].amount_token_atomic, "117600000000000000");
});

test("rejects a changed evidence body", () => {
  const envelope = fixtureEnvelope();
  envelope.evidence.players[0].total_due_micro += 1;
  assert.throws(() => validateSettlementEnvelope(envelope), /settlement_evidence_hash_mismatch/);
});

test("rejects evidence that does not conserve gross admission", () => {
  const envelope = fixtureEnvelope();
  envelope.evidence.allocations.conservation_delta_micro = 1;
  envelope.evidence_sha256 = hashEvidence(envelope.evidence);
  assert.throws(
    () => validateSettlementEnvelope(envelope),
    /settlement_monetary_conservation_mismatch/
  );
});

test("requires configured destinations only for nonzero allocations", () => {
  const validated = validateSettlementEnvelope(fixtureEnvelope());
  assert.throws(
    () => buildTransferInstructions(validated, {}),
    /invalid_gameplay_referral_address/
  );
});

function fixtureEnvelope() {
  const evidence = {
    schema_version: 2,
    match_id: "match-1",
    ruleset_id: "evanopolis_v1",
    mode: "paid_room",
    finalized_revision: 42,
    reason: "last_player_standing",
    player_count: 2,
    ticket_micro: 100_000,
    admitted_buy_in_micro: 200_000,
    admission_referral_micro: 4_000,
    game_pool_micro: 196_000,
    randomness: {
      seed_commitment: "a".repeat(64),
      seed_reveal: "b".repeat(64),
      dice_roll_count: 10,
      jackpot_draw_count: 2
    },
    players: [
      player(1, PLAYER_A, "100000000000000000", "98000000000000000", 117_600),
      player(2, PLAYER_B, "100000000000000000", "98000000000000000", 19_600)
    ],
    allocations: {
      players_total_due_micro: 137_200,
      referral_program_micro: 44_100,
      burn_micro: 14_700,
      game_settlement_total_micro: 196_000,
      admission_referral_micro: 4_000,
      total_external_allocation_micro: 200_000,
      conservation_delta_micro: 0
    }
  };
  return { evidence_sha256: hashEvidence(evidence), evidence };
}

function player(rank, walletAddress, gross, net, totalDue) {
  return {
    rank,
    player_id: `player_${rank}`,
    seat_index: rank - 1,
    wallet_address: walletAddress,
    payment: {
      tx_hash: `0x${String(rank).repeat(64)}`,
      log_index: rank,
      block_number: 100 + rank,
      amount_token_atomic: gross,
      net_amount_token_atomic: net,
      referral_amount_token_atomic: "2000000000000000",
      potential_referrer: REFERRAL
    },
    gameplay_balance_micro: rank === 1 ? 19_600 : 0,
    prize_award_micro: rank === 1 ? 98_000 : 19_600,
    total_due_micro: totalDue
  };
}

function hashEvidence(evidence) {
  return createHash("sha256").update(JSON.stringify(evidence), "utf8").digest("hex");
}
