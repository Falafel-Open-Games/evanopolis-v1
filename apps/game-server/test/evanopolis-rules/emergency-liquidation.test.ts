import assert from "node:assert/strict";
import test from "node:test";
import {
  clearBankruptPlayerAssets,
  emergencyLiquidationForObligation,
  transferPendingOrdersToCreditor
} from "../../src/evanopolis-rules/emergency-liquidation.js";
import type { EvanopolisMatchState } from "../../src/evanopolis-rules/evanopolis-state.js";

function baseState(overrides: Partial<EvanopolisMatchState> = {}): EvanopolisMatchState {
  return {
    match_id: "liquidation-test",
    random_seed: "test-seed",
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: 50,
    entry_fee_tier: "custom",
    ticket_micro: 50_000_000,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: 50_000_000,
    player_starting_balance_micro: 50_000_000,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 0,
    has_rolled_current_turn: true,
    players: [
      {
        player_id: "player_1",
        position: 0,
        status: "active",
        eva_balance: 0,
        eva_balance_micro: 0
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: 50,
        eva_balance_micro: 50_000_000
      }
    ],
    card_decks: [],
    terrain_ownership: [],
    special_property_ownership: [],
    terrain_developments: [],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: null,
    dice: null,
    jailed_player_ids: [],
    ...overrides
  };
}

function monetaryTotal(state: EvanopolisMatchState): number {
  return state.players.reduce((total, player) => total + player.eva_balance_micro, 0)
    + state.bank_reserve_micro
    + state.jackpot_balance_micro
    + state.referral_balance_micro
    + state.burned_eva_micro;
}

test("affordable obligations do not liquidate assets", () => {
  const state = baseState({
    players: [
      {
        player_id: "player_1",
        position: 0,
        status: "active",
        eva_balance: 1,
        eva_balance_micro: 1_000_000
      }
    ],
    terrain_ownership: [{ space_id: "terrain_caracas_1", owner_player_id: "player_1" }]
  });

  const result = emergencyLiquidationForObligation(state, "player_1", 500_000);

  assert.equal(result.solvent, true);
  assert.equal(result.state, state);
  assert.deepEqual(result.events, []);
});

test("liquidation cancels pending orders then removes delivered development only as needed", () => {
  const state = baseState({
    bank_reserve_micro: 1_600_000,
    final_prize_fund_micro: 0,
    terrain_ownership: [{ space_id: "terrain_caracas_1", owner_player_id: "player_1" }],
    terrain_developments: [{
      space_id: "terrain_caracas_1",
      level: 3,
      has_container: true,
      machine_lot_count: 2
    }],
    development_orders: [{
      order_id: "order_1",
      player_id: "player_1",
      space_id: "terrain_caracas_1",
      development_kind: "machine_lot",
      price_eva: 0.2,
      price_micro: 200_000,
      target_level: 4,
      created_revision: 1
    }]
  });

  const result = emergencyLiquidationForObligation(state, "player_1", 1_600_000);

  assert.equal(result.solvent, true);
  assert.equal(result.state.players[0]?.eva_balance_micro, 1_600_000);
  assert.equal(result.state.bank_reserve_micro, 0);
  assert.deepEqual(result.state.development_orders, []);
  assert.deepEqual(result.state.terrain_developments, []);
  assert.deepEqual(result.state.terrain_ownership, state.terrain_ownership);
  assert.deepEqual(
    result.events.filter((event) => event.type === "asset_liquidated").map((event) => event.asset_type),
    ["pending_development", "machine_lot", "machine_lot", "container"]
  );
  assert.deepEqual(result.events.at(-1), {
    type: "emergency_liquidation_completed",
    player_id: "player_1",
    obligation_eva: 1.6,
    obligation_micro: 1_600_000,
    credited_eva: 1.6,
    credited_micro: 1_600_000,
    forfeited_eva: 0.6,
    forfeited_micro: 600_000,
    development_count: 4,
    property_count: 0,
    assets_liquidated_count: 4
  });
});

test("property liquidation uses price then board order and forfeits excess value", () => {
  const state = baseState({
    bank_reserve_micro: 1_250_000,
    final_prize_fund_micro: 0,
    terrain_ownership: [
      { space_id: "terrain_caracas_2", owner_player_id: "player_1" },
      { space_id: "terrain_caracas_1", owner_player_id: "player_1" }
    ],
    special_property_ownership: [
      { space_id: "special_importer_1", owner_player_id: "player_1" }
    ]
  });

  const result = emergencyLiquidationForObligation(state, "player_1", 1_250_000);

  assert.equal(result.solvent, true);
  assert.equal(result.state.players[0]?.eva_balance_micro, 1_250_000);
  assert.equal(result.state.bank_reserve_micro, 0);
  assert.deepEqual(result.state.terrain_ownership, []);
  assert.deepEqual(result.state.special_property_ownership, []);
  assert.deepEqual(
    result.events.filter((event) => event.type === "asset_liquidated").map((event) => event.space_id),
    ["terrain_caracas_1", "terrain_caracas_2", "special_importer_1"]
  );
});

test("bank liquidity caps buybacks and an insolvent preflight leaves assets untouched", () => {
  const state = baseState({
    bank_reserve_micro: 700_000,
    final_prize_fund_micro: 0,
    terrain_ownership: [{ space_id: "terrain_caracas_1", owner_player_id: "player_1" }],
    terrain_developments: [{
      space_id: "terrain_caracas_1",
      level: 1,
      has_container: true,
      machine_lot_count: 0
    }]
  });

  const result = emergencyLiquidationForObligation(state, "player_1", 800_000);

  assert.equal(result.solvent, false);
  assert.equal(result.state, state);
  assert.deepEqual(result.events, []);
});

test("liquidation transfers EVA from the bank without changing the monetary total", () => {
  const state = baseState({
    bank_reserve_micro: 800_000,
    final_prize_fund_micro: 0,
    players: [{
      player_id: "player_1",
      position: 0,
      status: "active",
      eva_balance: 0.2,
      eva_balance_micro: 200_000
    }],
    terrain_ownership: [{ space_id: "terrain_caracas_1", owner_player_id: "player_1" }],
    terrain_developments: [{
      space_id: "terrain_caracas_1",
      level: 1,
      has_container: true,
      machine_lot_count: 0
    }]
  });

  const result = emergencyLiquidationForObligation(state, "player_1", 1_000_000);

  assert.equal(result.solvent, true);
  assert.equal(result.state.players[0]?.eva_balance_micro, 1_000_000);
  assert.equal(result.state.bank_reserve_micro, 0);
  assert.equal(monetaryTotal(result.state), monetaryTotal(state));
});

test("an insolvent preflight leaves every asset untouched", () => {
  const state = baseState({
    players: [{
      player_id: "player_1",
      position: 0,
      status: "active",
      eva_balance: 0.1,
      eva_balance_micro: 100_000
    }],
    terrain_ownership: [{ space_id: "terrain_caracas_1", owner_player_id: "player_1" }],
    terrain_developments: [{
      space_id: "terrain_caracas_1",
      level: 1,
      has_container: true,
      machine_lot_count: 0
    }]
  });

  const result = emergencyLiquidationForObligation(state, "player_1", 2_000_000);

  assert.equal(result.solvent, false);
  assert.equal(result.state, state);
  assert.deepEqual(result.events, []);
});

test("bankruptcy helpers transfer pending orders or clear bank-returned assets", () => {
  const state = baseState({
    terrain_ownership: [{ space_id: "terrain_caracas_1", owner_player_id: "player_1" }],
    special_property_ownership: [{ space_id: "special_importer_1", owner_player_id: "player_1" }],
    terrain_developments: [{
      space_id: "terrain_caracas_1",
      level: 1,
      has_container: true,
      machine_lot_count: 0
    }],
    development_orders: [{
      order_id: "order_1",
      player_id: "player_1",
      space_id: "terrain_caracas_1",
      development_kind: "machine_lot",
      price_eva: 1,
      price_micro: 1_000_000,
      target_level: 2,
      created_revision: 1
    }]
  });

  assert.equal(
    transferPendingOrdersToCreditor(
      state.development_orders,
      "player_1",
      "player_2",
      new Set(["terrain_caracas_1"])
    )[0]?.player_id,
    "player_2"
  );
  assert.deepEqual(clearBankruptPlayerAssets(state, "player_1"), {
    terrain_ownership: [],
    special_property_ownership: [],
    terrain_developments: [],
    development_orders: []
  });
});
