import assert from "node:assert/strict";
import test from "node:test";
import { EvanopolisRulesAdapter } from "../../src/evanopolis-rules/evanopolis-rules-adapter.js";
import { createFinalSettlement } from "../../src/evanopolis-rules/final-settlement.js";
import { buildSettlementEvidence } from "../../src/evanopolis-rules/settlement-evidence.js";
import type { EvanopolisMatchState } from "../../src/evanopolis-rules/evanopolis-state.js";
import type { PersistedMatch } from "../../src/multiplayer-core/match-persistence.js";

test("paid settlement evidence binds ranked awards to wallets and payment logs", () => {
  const persisted = finishedMatch("paid_room");
  const first = buildSettlementEvidence(persisted);
  const second = buildSettlementEvidence(structuredClone(persisted));

  assert.deepEqual(second, first);
  assert.deepEqual(buildSettlementEvidence({ ...persisted, revision: 11 }), first);
  assert.match(first?.evidence_sha256 ?? "", /^[0-9a-f]{64}$/);
  assert.equal(first?.evidence.finalized_revision, 9);
  const players = first?.evidence.players as Record<string, unknown>[];
  assert.equal(players[0]?.wallet_address, walletAddress(1));
  assert.equal((players[0]?.payment as Record<string, unknown>).tx_hash, transactionHash(1));
  assert.equal(players[0]?.total_due_micro, 688_000);
  assert.equal((players[0]?.payment as Record<string, unknown>).net_amount_token_atomic, "490000000000000000");
  assert.equal((players[0]?.payment as Record<string, unknown>).referral_amount_token_atomic, "10000000000000000");
  assert.equal(
    (players[0]?.payment as Record<string, unknown>).potential_referrer,
    "0x0000000000000000000000000000000000000009"
  );
  assert.equal(players[1]?.wallet_address, walletAddress(2));
  assert.deepEqual(first?.evidence.allocations, {
    players_total_due_micro: 880_000,
    referral_program_micro: 75_000,
    burn_micro: 25_000,
    game_settlement_total_micro: 980_000,
    admission_referral_micro: 20_000,
    total_external_allocation_micro: 1_000_000,
    conservation_delta_micro: 0
  });
});

test("unfinished matches have no settlement evidence", () => {
  const persisted = finishedMatch("paid_room");
  assert.equal(buildSettlementEvidence({ ...persisted, phase: "active" }), undefined);
});

test("paid settlement evidence rejects a missing admission proof", () => {
  const persisted = finishedMatch("paid_room");
  const players = persisted.players.map((player) => player.player_id === "player_1"
    ? { ...player, admission_evidence: undefined }
    : player);
  assert.throws(
    () => buildSettlementEvidence({ ...persisted, players }),
    /settlement_evidence_invalid_admission:player_1/
  );
});

function finishedMatch(join_mode: "free_play" | "paid_room"): PersistedMatch<EvanopolisMatchState> {
  const initial = new EvanopolisRulesAdapter().createInitialState("settlement-evidence", 2, {
    ticket_eva: 0.5,
    entry_fee_tier: "average",
    ticket_micro: 500_000,
    ...(join_mode === "paid_room" ? { game_pool_micro_per_player: 490_000 } : {}),
    random_seed: "settlement-evidence-seed"
  });
  const players = initial.players.map((player, index) => ({
    ...player,
    status: index === 0 ? "active" as const : "game_over" as const,
    eva_balance: index === 0 ? 0.4 : 0,
    eva_balance_micro: index === 0 ? 400_000 : 0
  }));
  const final_settlement = createFinalSettlement(
    initial.match_id,
    players,
    ["player_2"],
    {
      locked_final_prize_fund_micro: join_mode === "paid_room" ? 480_000 : 500_000,
      remaining_bank_reserve_micro: 0,
      unawarded_jackpot_micro: 0,
      referral_balance_micro: 75_000,
      burned_eva_micro: 25_000
    }
  );
  return {
    format_version: 8,
    match_id: initial.match_id,
    join_mode,
    player_count: 2,
    phase: "finished",
    revision: 10,
    state: {
      ...initial,
      players,
      elimination_order: ["player_2"],
      bank_reserve_micro: 0,
      jackpot_balance_micro: 0,
      final_prize_fund_micro: 0,
      referral_balance_micro: 75_000,
      burned_eva_micro: 25_000,
      final_settlement
    },
    players: [0, 1].map((seat_index) => ({
      player_id: `player_${seat_index + 1}`,
      client_id: join_mode === "paid_room" ? `wallet:${walletAddress(seat_index + 1)}` : `client-${seat_index}`,
      seat_index,
      connected: false,
      ...(join_mode === "free_play" ? {} : {
        admission_evidence: {
          wallet_address: walletAddress(seat_index + 1),
          payment_tx_hash: transactionHash(seat_index + 1),
          payment_log_index: seat_index,
          payment_block_number: 100 + seat_index,
          payment_amount_token_atomic: "500000000000000000",
          payment_net_amount_token_atomic: "490000000000000000",
          payment_potential_referrer: "0x0000000000000000000000000000000000000009"
        }
      })
    })),
    spectators: [],
    recent_events: [{
      match_id: initial.match_id,
      revision: 9,
      event: {
        type: "game_ended",
        winner_player_id: "player_1"
      }
    }],
    turn_deadline_at: null
  };
}

function walletAddress(index: number): string {
  return `0x${index.toString(16).padStart(40, "0")}`;
}

function transactionHash(index: number): string {
  return `0x${index.toString(16).padStart(64, "0")}`;
}
