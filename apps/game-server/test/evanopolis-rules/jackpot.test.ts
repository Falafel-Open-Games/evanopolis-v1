import assert from "node:assert/strict";
import test from "node:test";
import { EvanopolisRulesAdapter } from "../../src/evanopolis-rules/evanopolis-rules-adapter.js";
import { drawJackpot } from "../../src/evanopolis-rules/jackpot.js";
import type { CommandEnvelope, MatchContext } from "../../src/multiplayer-core/types.js";

test("jackpot draw is deterministic, domain separated, and has six outcomes", () => {
  const outcomes = Array.from({ length: 240 }, (_value, draw_index) => (
    drawJackpot("jackpot-test-seed", draw_index, 0).segment_index
  ));
  assert.deepEqual(new Set(outcomes), new Set([0, 1, 2, 3, 4, 5]));
  assert.deepEqual(outcomes, Array.from({ length: 240 }, (_value, draw_index) => (
    drawJackpot("jackpot-test-seed", draw_index, 0).segment_index
  )));
  assert.notDeepEqual(outcomes, Array.from({ length: 240 }, (_value, draw_index) => (
    drawJackpot("different-seed", draw_index, 0).segment_index
  )));
});

test("crossing Start draws once and awards the complete jackpot on the player color", () => {
  const rules = new EvanopolisRulesAdapter();
  const random_seed = seedForJackpotSegment(0);
  const initial_state = rules.createInitialState("demo", 2, {
    random_seed,
    entry_fee_tier: "average",
    ticket_micro: 500_000
  });
  const jackpot_balance_micro = initial_state.jackpot_balance_micro;
  const starting_balance_micro = initial_state.players[0]?.eva_balance_micro ?? 0;
  const state = {
    ...initial_state,
    bank_reserve_micro: 0,
    players: initial_state.players.map((player, index) => index === 0
      ? { ...player, position: 34 }
      : player)
  };
  const context: MatchContext = {
    match_id: "demo",
    revision: 2,
    phase: "active",
    players: [
      { player_id: "player_1", client_id: "client-a", seat_index: 0, connected: true },
      { player_id: "player_2", client_id: "client-b", seat_index: 1, connected: true }
    ],
    spectators: [],
    recent_events: [],
    turn_deadline_at: null
  };
  const command: CommandEnvelope = {
    type: "request_roll",
    match_id: "demo",
    client_id: "client-a",
    player_id: "player_1",
    seen_revision: 2,
    payload: {}
  };

  const result = rules.handleCommand(state, command, context);
  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.jackpot_draw_count, 1);
  assert.equal(result.state.jackpot_balance_micro, 0);
  assert.equal(
    result.state.players[0]?.eva_balance_micro,
    starting_balance_micro + jackpot_balance_micro
  );
  assert.deepEqual((result.events ?? []).filter((event) => event.type === "jackpot_drawn"), [
    {
      type: "jackpot_drawn",
      player_id: "player_1",
      draw_index: 0,
      segment_index: 0,
      player_segment_index: 0,
      won: true,
      jackpot_balance_before_micro: jackpot_balance_micro,
      jackpot_balance_before_eva: jackpot_balance_micro / 1_000_000,
      amount_micro: jackpot_balance_micro,
      amount_eva: jackpot_balance_micro / 1_000_000,
      jackpot_balance_after_micro: 0,
      exact_landing: false
    }
  ]);
});

test("game end transfers the complete remaining jackpot to the final prize fund exactly once", () => {
  const rules = new EvanopolisRulesAdapter();
  const initial_state = rules.createInitialState("final-jackpot", 2, {
    random_seed: "final-jackpot-seed",
    entry_fee_tier: "average",
    ticket_micro: 500_000
  });
  const jackpot_balance_micro = initial_state.jackpot_balance_micro;
  const winner_balance_before_micro = initial_state.players[1]?.eva_balance_micro ?? 0;
  const final_prize_fund_before_micro = initial_state.final_prize_fund_micro;
  assert.ok(jackpot_balance_micro > 0);
  const state = {
    ...initial_state,
    has_rolled_current_turn: true,
    players: initial_state.players.map((player, index) => index === 0
      ? { ...player, eva_balance: 0, eva_balance_micro: 0 }
      : player),
    terrain_ownership: [
      { space_id: "terrain_asuncion_1", owner_player_id: "player_2" }
    ],
    pending_rent: {
      space_id: "terrain_asuncion_1",
      payer_player_id: "player_1",
      owner_player_id: "player_2",
      rent_eva: 1,
      rent_micro: 1_000_000
    }
  };
  const context: MatchContext = {
    match_id: "final-jackpot",
    revision: 9,
    phase: "active",
    players: [
      { player_id: "player_1", client_id: "client-a", seat_index: 0, connected: true },
      { player_id: "player_2", client_id: "client-b", seat_index: 1, connected: true }
    ],
    spectators: [],
    recent_events: [],
    turn_deadline_at: null
  };
  const command: CommandEnvelope = {
    type: "request_declare_bankruptcy",
    match_id: "final-jackpot",
    client_id: "client-a",
    player_id: "player_1",
    seen_revision: 9,
    payload: {}
  };

  const result = rules.handleCommand(state, command, context);
  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.jackpot_balance_micro, 0);
  assert.equal(
    result.state.players[1]?.eva_balance_micro,
    winner_balance_before_micro
  );
  assert.equal(
    result.state.final_prize_fund_micro,
    0
  );
  assert.equal(
    result.state.final_settlement?.total_final_prize_fund_micro,
    final_prize_fund_before_micro + jackpot_balance_micro + initial_state.bank_reserve_micro
  );
  assert.deepEqual(
    (result.events ?? []).filter((event) => event.type === "jackpot_transferred_to_final_prize_fund"),
    [
    {
      type: "jackpot_transferred_to_final_prize_fund",
      amount_micro: jackpot_balance_micro,
      amount_eva: jackpot_balance_micro / 1_000_000,
      jackpot_balance_after_micro: 0,
      final_prize_fund_after_micro: final_prize_fund_before_micro + jackpot_balance_micro,
      reason: "match_ended"
    }
    ]
  );
  assert.deepEqual((result.events ?? []).slice(-3).map((event) => event.type), [
    "jackpot_transferred_to_final_prize_fund",
    "final_prizes_settled",
    "game_ended"
  ]);
});

function seedForJackpotSegment(segment_index: number): string {
  for (let candidate = 0; candidate < 10_000; candidate += 1) {
    const seed = `jackpot-seed-${candidate}`;
    if (drawJackpot(seed, 0, 0).segment_index === segment_index) {
      return seed;
    }
  }
  throw new Error(`Could not find jackpot segment ${segment_index}`);
}

