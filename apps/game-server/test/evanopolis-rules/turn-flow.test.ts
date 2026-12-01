import assert from "node:assert/strict";
import test from "node:test";
import { EvanopolisRulesAdapter, MatchRegistry } from "../../src/index.js";
import type {
  CommandEnvelope,
  EvanopolisDefinition,
  EvanopolisMatchState,
  EvanopolisSnapshot,
  MatchContext
} from "../../src/index.js";
import { evaMicroFromDecimal } from "../../src/evanopolis-rules/eva-money.js";

const RawTestStartingBalanceEva = 50;
const RawTestStartingBalanceMicro = evaMicroFromDecimal(String(RawTestStartingBalanceEva));
const RawTestTicketMicro = evaMicroFromDecimal("62.5");

function createMatch(random_seed = "evanopolis:demo") {
  const registry = new MatchRegistry<EvanopolisMatchState, EvanopolisSnapshot, EvanopolisDefinition>({
    player_count: 3,
    rules: new EvanopolisRulesAdapter()
  });
  return registry.getOrCreate("demo", 3, {
    random_seed,
    entry_fee_tier: "custom",
    ticket_micro: RawTestTicketMicro
  });
}

function createActiveMatch(random_seed = "evanopolis:demo") {
  const match = createMatch(random_seed);
  match.join("client-a");
  match.join("client-b");
  match.join("client-c");
  return match;
}

function createActiveMatchWithRolls(rolls: readonly [number, number][]) {
  return createActiveMatch(seedForRolls(rolls));
}

function createAveragePaidMatchWithRolls(rolls: readonly [number, number][]) {
  const registry = new MatchRegistry<EvanopolisMatchState, EvanopolisSnapshot, EvanopolisDefinition>({
    player_count: 3,
    rules: new EvanopolisRulesAdapter()
  });
  const match = registry.getOrCreate("demo", 3, {
    random_seed: seedForRolls(rolls),
    ticket_eva: 0.5,
    entry_fee_tier: "average",
    ticket_micro: 500_000
  });
  match.join("client-a");
  match.join("client-b");
  match.join("client-c");
  return match;
}

function command(overrides: Partial<CommandEnvelope>): CommandEnvelope {
  return {
    type: "request_roll",
    match_id: "demo",
    client_id: "client-a",
    player_id: "player_1",
    seen_revision: 3,
    payload: {},
    ...overrides
  };
}

function expectedPurchaseDistribution(
  gross_amount_micro: number,
  source_type: string,
  source_id: string,
  initial_jackpot_micro = 0,
  initial_final_prize_fund_micro = 0
) {
  const referral_amount_micro = Math.floor(gross_amount_micro * 3 / 10);
  const burn_amount_micro = Math.floor(gross_amount_micro / 10);
  const jackpot_amount_micro = Math.floor(gross_amount_micro / 10);
  const final_prize_fund_amount_micro = gross_amount_micro
    - referral_amount_micro
    - burn_amount_micro
    - jackpot_amount_micro;
  return {
    type: "purchase_payment_distributed",
    source_type,
    source_player_id: "player_1",
    source_id,
    gross_amount_micro,
    referral_amount_micro,
    burn_amount_micro,
    jackpot_amount_micro,
    final_prize_fund_amount_micro,
    referral_balance_micro: referral_amount_micro,
    burned_eva_micro: burn_amount_micro,
    jackpot_balance_micro: initial_jackpot_micro + jackpot_amount_micro,
    final_prize_fund_micro: initial_final_prize_fund_micro + final_prize_fund_amount_micro
  };
}

function monetaryTotal(state: EvanopolisMatchState): number {
  return state.players.reduce((total, player) => total + player.eva_balance_micro, 0)
    + state.bank_reserve_micro
    + state.final_prize_fund_micro
    + state.jackpot_balance_micro
    + state.referral_balance_micro
    + state.burned_eva_micro;
}

function seedForRolls(rolls: readonly [number, number][]): string {
  for (let seed_index = 0; seed_index < 10000; seed_index += 1) {
    const seed = `test-seed-${seed_index}`;
    const matches = rolls.every(([die_1, die_2], roll_index) =>
      deterministicTestDie(seed, roll_index, 1) === die_1
      && deterministicTestDie(seed, roll_index, 2) === die_2
    );
    if (matches) {
      return seed;
    }
  }

  throw new Error(`No deterministic dice seed found for ${JSON.stringify(rolls)}`);
}

function deterministicTestDie(random_seed: string, dice_roll_count: number, die_index: number): number {
  return Math.floor(seededTestRandom(`${random_seed}:dice:${dice_roll_count}:${die_index}`)() * 6) + 1;
}

function seededTestRandom(seed: string): () => number {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    state ^= seed.charCodeAt(index);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

test("non-active player cannot roll", () => {
  const match = createActiveMatch();

  const result = match.handleCommand(
    command({
      client_id: "client-b",
      player_id: "player_2"
    })
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "not_active_player");
  }
});

test("gameplay command before active match phase is rejected by rules", () => {
  const match = createMatch();
  match.join("client-a");

  const result = match.handleCommand(
    command({
      seen_revision: match.getRevision()
    })
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "match_not_active");
  }
});

test("active player can roll once and the snapshot contains renderable dice and pawn state", () => {
  const match = createActiveMatch("test-seed-25");

  const result = match.handleCommand(command({}));

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  const player = result.snapshot.players[0];
  assert.ok(player !== undefined);
  assert.equal(player.position, 7);
  assert.equal(player.eva_balance, RawTestStartingBalanceEva);
  assert.ok(result.snapshot.dice !== null);
  assert.equal(result.snapshot.dice_roll_count, 1);
  assert.equal(result.snapshot.dice.die_1, 3);
  assert.equal(result.snapshot.dice.die_2, 4);
  assert.equal(result.snapshot.dice.total, result.snapshot.dice.die_1 + result.snapshot.dice.die_2);
  assert.deepEqual(result.snapshot.available_actions, ["request_purchase_property", "request_end_turn"]);
  assert.equal(result.snapshot.revision, 4);
  assert.deepEqual(result.events, [
    {
      match_id: "demo",
      revision: 4,
      event: {
        type: "dice_rolled",
        player_id: "player_1",
        die_1: result.snapshot.dice.die_1,
        die_2: result.snapshot.dice.die_2,
        total: result.snapshot.dice.total,
        from_position: 0,
        to_position: player.position
      }
    }
  ]);
});

test("same match seed reproduces the same first dice roll", () => {
  const seed = seedForRolls([[3, 4]]);
  const first_match = createActiveMatch(seed);
  const second_match = createActiveMatch(seed);

  const first_result = first_match.handleCommand(command({}));
  const second_result = second_match.handleCommand(command({}));

  assert.equal(first_result.accepted, true);
  assert.equal(second_result.accepted, true);
  if (!first_result.accepted || !second_result.accepted) {
    return;
  }
  assert.deepEqual(first_result.snapshot.dice, second_result.snapshot.dice);
  assert.equal(first_result.snapshot.dice_roll_count, 1);
  assert.equal(second_result.snapshot.dice_roll_count, 1);
});

test("passing salida credits 2 EVA and records a jackpot free roll award", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    ...stateReadyToRollAt(34, seedForRolls([[1, 2]])),
    bank_reserve_micro: 10_000_000,
    final_prize_fund_micro: 0,
  };
  const context: MatchContext = activeContext(3);

  const result = rules.handleCommand(state, command({ seen_revision: context.revision }), context);

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.players[0]?.position, 1);
  assert.equal(result.state.players[0]?.eva_balance, RawTestStartingBalanceEva + 2);
  assert.deepEqual(result.events, [
    {
      type: "dice_rolled",
      player_id: "player_1",
      die_1: 1,
      die_2: 2,
      total: 3,
      from_position: 34,
      to_position: 1
    },
    {
      type: "start_bonus_collected",
      player_id: "player_1",
      from_position: 34,
      to_position: 1,
      amount_eva: 2,
      amount_micro: 2_000_000,
      nominal_amount_micro: 2_000_000,
      bank_reserve_after_micro: 8_000_000,
      jackpot_free_rolls_awarded: 1,
      exact_landing: false
    }
  ]);
});

test("landing exactly on salida credits 3 EVA total", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    ...stateReadyToRollAt(31, seedForRolls([[2, 3]])),
    bank_reserve_micro: 10_000_000,
    final_prize_fund_micro: 0,
  };
  const context: MatchContext = activeContext(3);

  const result = rules.handleCommand(state, command({ seen_revision: context.revision }), context);

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.players[0]?.position, 0);
  assert.equal(result.state.players[0]?.eva_balance, RawTestStartingBalanceEva + 3);
  assert.deepEqual(result.events, [
    {
      type: "dice_rolled",
      player_id: "player_1",
      die_1: 2,
      die_2: 3,
      total: 5,
      from_position: 31,
      to_position: 0
    },
    {
      type: "start_bonus_collected",
      player_id: "player_1",
      from_position: 31,
      to_position: 0,
      amount_eva: 3,
      amount_micro: 3_000_000,
      nominal_amount_micro: 3_000_000,
      bank_reserve_after_micro: 7_000_000,
      jackpot_free_rolls_awarded: 1,
      exact_landing: true
    }
  ]);
});

test("movement that does not cross salida does not award a start bonus", () => {
  const rules = new EvanopolisRulesAdapter();
  const state = stateReadyToRollAt(0, seedForRolls([[3, 4]]));
  const context: MatchContext = activeContext(3);

  const result = rules.handleCommand(state, command({ seen_revision: context.revision }), context);

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.players[0]?.position, 7);
  assert.equal(result.state.players[0]?.eva_balance, RawTestStartingBalanceEva);
  assert.equal((result.events ?? []).some((event) => event.type === "start_bonus_collected"), false);
});

test("paid Start reward drains the remaining bank reserve as a partial payout", () => {
  const rules = new EvanopolisRulesAdapter();
  const initial_state = rules.createInitialState("demo", 3, {
    ticket_eva: 0.5,
    entry_fee_tier: "average",
    ticket_micro: 500_000,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: 500_000,
    random_seed: seedForRolls([[1, 2]])
  });
  const starting_balance_micro = initial_state.players[0]?.eva_balance_micro ?? 0;
  const state: EvanopolisMatchState = {
    ...initial_state,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 7_000,
    final_prize_fund_micro: 0,
    players: initial_state.players.map((player, index) => index === 0
      ? { ...player, position: 34 }
      : player)
  };

  const result = rules.handleCommand(state, command({}), activeContext(3));

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.players[0]?.eva_balance_micro, starting_balance_micro + 7_000);
  assert.equal(result.state.bank_reserve_micro, 0);
  assert.equal(rules.buildPublicSnapshot(result.state, activeContext(4), "client-a").bank_reserve_micro, 0);
  assert.deepEqual(result.events?.[1], {
    type: "start_bonus_collected",
    player_id: "player_1",
    from_position: 34,
    to_position: 1,
    amount_eva: 0.007,
    amount_micro: 7_000,
    nominal_amount_micro: 16_000,
    bank_reserve_after_micro: 0,
    jackpot_free_rolls_awarded: 1,
    exact_landing: false
  });
});

test("paid Start reward pays zero when the bank reserve is empty", () => {
  const rules = new EvanopolisRulesAdapter();
  const initial_state = rules.createInitialState("demo", 3, {
    ticket_eva: 0.5,
    entry_fee_tier: "average",
    ticket_micro: 500_000,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: 500_000,
    random_seed: seedForRolls([[1, 2]])
  });
  const starting_balance_micro = initial_state.players[0]?.eva_balance_micro ?? 0;
  const state: EvanopolisMatchState = {
    ...initial_state,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    players: initial_state.players.map((player, index) => index === 0
      ? { ...player, position: 34 }
      : player)
  };

  const result = rules.handleCommand(state, command({}), activeContext(3));

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.players[0]?.eva_balance_micro, starting_balance_micro);
  assert.equal(result.state.bank_reserve_micro, 0);
  assert.equal(result.events?.[1]?.amount_micro, 0);
  assert.equal(result.events?.[1]?.nominal_amount_micro, 16_000);
});

test("landing on jail marks the player to skip their next turn", () => {
  const rules = new EvanopolisRulesAdapter();
  const state = stateReadyToRollAt(15, seedForRolls([[1, 2]]));
  const context: MatchContext = activeContext(3);

  const result = rules.handleCommand(state, command({ seen_revision: context.revision }), context);

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.players[0]?.position, 18);
  assert.deepEqual(result.state.jailed_player_ids, ["player_1"]);
  const snapshot = rules.buildPublicSnapshot(result.state, context, "client-a");
  assert.equal(snapshot.has_rolled_current_turn, true);
  assert.deepEqual(result.events, [
    {
      type: "dice_rolled",
      player_id: "player_1",
      die_1: 1,
      die_2: 2,
      total: 3,
      from_position: 15,
      to_position: 18
    },
    {
      type: "player_jailed",
      player_id: "player_1",
      space_id: "jail",
      skip_turns: 1
    }
  ]);
});

test("ending the landing turn does not serve the jail sentence yet", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    ...stateReadyToRollAt(18, "test-seed"),
    has_rolled_current_turn: true,
    jailed_player_ids: ["player_1"]
  };
  const context: MatchContext = activeContext(3);

  const result = rules.handleCommand(
    state,
    command({
      type: "request_end_turn",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.deepEqual(result.state.jailed_player_ids, ["player_1"]);
  assert.equal(result.state.active_player_index, 1);
  assert.deepEqual(result.events, [
    {
      type: "turn_ended",
      player_id: "player_1",
      next_player_id: "player_2"
    }
  ]);
});

test("jailed player serves a sentence instead of rolling on their next turn", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    ...stateReadyToRollAt(18, "test-seed"),
    jailed_player_ids: ["player_1"]
  };
  const context: MatchContext = activeContext(3);

  const jailed_snapshot = rules.buildPublicSnapshot(state, context, "client-a");
  assert.equal(jailed_snapshot.has_rolled_current_turn, false);
  assert.deepEqual(jailed_snapshot.available_actions, ["request_end_turn"]);

  const roll_result = rules.handleCommand(state, command({ seen_revision: context.revision }), context);
  assert.equal(roll_result.accepted, false);
  if (!roll_result.accepted) {
    assert.equal(roll_result.reason, "player_jailed");
  }

  const result = rules.handleCommand(
    state,
    command({
      type: "request_end_turn",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.deepEqual(result.state.jailed_player_ids, []);
  assert.equal(result.state.active_player_index, 1);
  assert.deepEqual(result.events, [
    {
      type: "jail_sentence_served",
      player_id: "player_1",
      space_id: "jail"
    },
    {
      type: "turn_ended",
      player_id: "player_1",
      next_player_id: "player_2"
    }
  ]);
});

test("landing on destiny waits for acknowledgement before applying card effect", () => {
  const match = createActiveMatch("test-seed-14");

  const roll_result = match.handleCommand(command({}));

  assert.equal(roll_result.accepted, true);
  if (!roll_result.accepted) {
    return;
  }

  const pending_card = roll_result.snapshot.pending_card_resolution;
  assert.ok(pending_card !== null);
  assert.equal(pending_card.deck_id, "destiny");
  assert.equal(pending_card.player_id, "player_1");
  assert.equal(pending_card.space_id, "destiny_1");
  assert.equal(pending_card.effect.type, "eva_delta");
  assert.equal(roll_result.snapshot.players[0]?.position, 12);
  assert.equal(roll_result.snapshot.dice_roll_count, 1);
  assert.equal(roll_result.snapshot.players[0]?.eva_balance, RawTestStartingBalanceEva);
  assert.deepEqual(roll_result.snapshot.available_actions, ["request_resolve_card"]);
  const observer_snapshot = match.snapshotFor("client-b");
  assert.deepEqual(observer_snapshot.pending_card_resolution, pending_card);
  assert.deepEqual(observer_snapshot.available_actions, []);
  assert.deepEqual(roll_result.events, [
    {
      match_id: "demo",
      revision: 4,
      event: {
        type: "dice_rolled",
        player_id: "player_1",
        die_1: 6,
        die_2: 6,
        total: 12,
        from_position: 0,
        to_position: 12
      }
    },
    {
      match_id: "demo",
      revision: 4,
      event: {
        type: "card_drawn",
        player_id: "player_1",
        space_id: "destiny_1",
        deck_id: "destiny",
        card_id: pending_card.card_id
      }
    }
  ]);

  const early_end_turn = match.handleCommand(command({
    type: "request_end_turn",
    seen_revision: match.getRevision()
  }));
  assert.equal(early_end_turn.accepted, false);
  if (!early_end_turn.accepted) {
    assert.equal(early_end_turn.reason, "card_resolution_required");
  }

  const resolve_result = match.handleCommand(command({
    type: "request_resolve_card",
    seen_revision: match.getRevision()
  }));
  assert.equal(resolve_result.accepted, true);
  if (!resolve_result.accepted) {
    return;
  }

  assert.equal(resolve_result.snapshot.pending_card_resolution, null);
  assert.equal(match.snapshotFor("client-b").pending_card_resolution, null);
  assert.equal(
    resolve_result.snapshot.players[0]?.eva_balance,
    RawTestStartingBalanceEva + pending_card.effect.amount_eva
  );
  assert.equal(resolve_result.snapshot.active_player_id, "player_1");
  assert.deepEqual(resolve_result.snapshot.available_actions, ["request_end_turn"]);
  assert.deepEqual(resolve_result.events, [
    {
      match_id: "demo",
      revision: 5,
      event: {
        type: "card_resolved",
        player_id: "player_1",
        space_id: "destiny_1",
        deck_id: "destiny",
        card_id: pending_card.card_id,
        effect_type: "eva_delta",
        amount_eva: pending_card.effect.amount_eva,
        amount_micro: pending_card.effect.amount_micro
      }
    },
    {
      match_id: "demo",
      revision: 5,
      event: {
        type: "bank_reserve_replenished",
        source_type: "negative_card",
        source_player_id: "player_1",
        source_id: pending_card.card_id,
        amount_micro: Math.abs(pending_card.effect.amount_micro),
        bank_reserve_micro: 20_750_000
      }
    }
  ]);
});

test("bank-creditor insolvency returns all assets and remaining EVA", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: "test-seed",
    dice_roll_count: 1,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 250_000,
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
        position: 12,
        status: "active",
        eva_balance: 1,
        eva_balance_micro: evaMicroFromDecimal(String(1))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_caracas_1",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [],
    terrain_developments: [],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: {
      deck_id: "destiny",
      card_id: "destiny_operating_tax",
      player_id: "player_1",
      space_id: "destiny_1",
      effect: {
        type: "eva_delta",
        amount_eva: -2,
        amount_micro: -2_000_000
      }
    },
    jailed_player_ids: [],
    dice: {
      die_1: 6,
      die_2: 6,
      total: 12
    }
  };
  const context: MatchContext = activeContext(1);

  assert.deepEqual(rules.buildPublicSnapshot(state, context, "client-a").available_actions, ["request_declare_bankruptcy"]);

  const resolve_result = rules.handleCommand(
    state,
    command({
      type: "request_resolve_card",
      seen_revision: context.revision
    }),
    context
  );
  assert.equal(resolve_result.accepted, false);
  if (!resolve_result.accepted) {
    assert.equal(resolve_result.reason, "insufficient_eva");
  }

  const game_over_result = rules.handleCommand(
    state,
    command({
      type: "request_declare_bankruptcy",
      seen_revision: context.revision
    }),
    context
  );
  assert.equal(game_over_result.accepted, true);
  if (!game_over_result.accepted) {
    return;
  }
  assert.equal(game_over_result.state.players[0]?.status, "game_over");
  assert.equal(game_over_result.state.players[0]?.eva_balance, 0);
  assert.equal(game_over_result.state.players[1]?.eva_balance, 50);
  assert.equal(game_over_result.state.jackpot_balance_micro, 0);
  assert.equal(game_over_result.state.final_prize_fund_micro, 0);
  assert.equal(game_over_result.state.pending_card_resolution, null);
  assert.deepEqual(game_over_result.state.terrain_ownership, []);
  assert.equal(game_over_result.state.bank_reserve_micro, 0);
  assert.deepEqual(game_over_result.state.elimination_order, ["player_1"]);
  assert.equal(game_over_result.state.final_settlement?.total_final_prize_fund_micro, 1_250_000);
  assert.deepEqual(
    game_over_result.state.final_settlement?.standings.map((standing) => ({
      rank: standing.rank,
      player_id: standing.player_id,
      prize_award_micro: standing.prize_award_micro
    })),
    [
      { rank: 1, player_id: "player_2", prize_award_micro: 750_000 },
      { rank: 2, player_id: "player_1", prize_award_micro: 500_000 }
    ]
  );
  assert.deepEqual(game_over_result.events, [
    {
      type: "player_eliminated",
      player_id: "player_1",
      reason: "insufficient_card_eva",
      space_id: "destiny_1",
      deck_id: "destiny",
      card_id: "destiny_operating_tax",
      amount_eva: -2,
      amount_micro: -2_000_000,
      returned_balance_micro: 1_000_000,
      returned_terrain_space_ids: ["terrain_caracas_1"],
      returned_special_property_space_ids: [],
      returned_development_space_ids: [],
      cancelled_order_ids: [],
      next_player_id: "player_2"
    },
    {
      type: "jackpot_transferred_to_final_prize_fund",
      amount_micro: 250_000,
      amount_eva: 0.25,
      jackpot_balance_after_micro: 0,
      final_prize_fund_after_micro: 250_000,
      reason: "match_ended"
    },
    {
      type: "final_prizes_settled",
      match_id: "demo",
      player_count: 2,
      total_final_prize_fund_micro: 1_250_000,
      total_final_prize_fund_eva: 1.25,
      locked_final_prize_fund_micro: 0,
      remaining_bank_reserve_micro: 1_000_000,
      unawarded_jackpot_micro: 250_000,
      referral_balance_micro: 0,
      burned_eva_micro: 0,
      standings: [
        {
          rank: 1,
          player_id: "player_2",
          gameplay_balance_micro: 50_000_000,
          gameplay_balance_eva: 50,
          prize_award_micro: 750_000,
          prize_award_eva: 0.75,
          total_due_micro: 50_750_000,
          total_due_eva: 50.75
        },
        {
          rank: 2,
          player_id: "player_1",
          gameplay_balance_micro: 0,
          gameplay_balance_eva: 0,
          prize_award_micro: 500_000,
          prize_award_eva: 0.5,
          total_due_micro: 500_000,
          total_due_eva: 0.5
        }
      ],
      reason: "last_player_standing"
    },
    {
      type: "game_ended",
      winner_player_id: "player_2",
      reason: "last_player_standing"
    }
  ]);
});

test("paid positive card reward drains the remaining bank reserve as a partial payout", () => {
  const rules = new EvanopolisRulesAdapter();
  const initial_state = rules.createInitialState("demo", 3, {
    ticket_eva: 0.5,
    entry_fee_tier: "average",
    ticket_micro: 500_000
  });
  const starting_balance_micro = initial_state.players[0]?.eva_balance_micro ?? 0;
  const state: EvanopolisMatchState = {
    ...initial_state,
    has_rolled_current_turn: true,
    bank_reserve_micro: 5_000,
    final_prize_fund_micro: 0,
    pending_card_resolution: {
      deck_id: "luck",
      card_id: "luck_unexpected_client",
      player_id: "player_1",
      space_id: "luck_1",
      effect: {
        type: "eva_delta",
        amount_eva: 0.008,
        amount_micro: 8_000
      }
    }
  };

  const result = rules.handleCommand(
    state,
    command({ type: "request_resolve_card" }),
    activeContext(3)
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.players[0]?.eva_balance_micro, starting_balance_micro + 5_000);
  assert.equal(result.state.bank_reserve_micro, 0);
  assert.equal(rules.buildPublicSnapshot(result.state, activeContext(4), "client-a").bank_reserve_micro, 0);
  assert.deepEqual(result.events, [{
    type: "card_resolved",
    player_id: "player_1",
    space_id: "luck_1",
    deck_id: "luck",
    card_id: "luck_unexpected_client",
    effect_type: "eva_delta",
    amount_eva: 0.005,
    amount_micro: 5_000,
    nominal_amount_micro: 8_000,
    bank_reserve_after_micro: 0
  }]);
});

test("paid positive card reward pays zero when the bank reserve is empty", () => {
  const rules = new EvanopolisRulesAdapter();
  const initial_state = rules.createInitialState("demo", 3, {
    ticket_eva: 0.5,
    entry_fee_tier: "average",
    ticket_micro: 500_000
  });
  const starting_balance_micro = initial_state.players[0]?.eva_balance_micro ?? 0;
  const state: EvanopolisMatchState = {
    ...initial_state,
    has_rolled_current_turn: true,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    pending_card_resolution: {
      deck_id: "luck",
      card_id: "luck_unexpected_client",
      player_id: "player_1",
      space_id: "luck_1",
      effect: {
        type: "eva_delta",
        amount_eva: 0.008,
        amount_micro: 8_000
      }
    }
  };

  const result = rules.handleCommand(
    state,
    command({ type: "request_resolve_card" }),
    activeContext(3)
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.players[0]?.eva_balance_micro, starting_balance_micro);
  assert.equal(result.state.bank_reserve_micro, 0);
  assert.equal(result.events?.[0]?.amount_micro, 0);
  assert.equal(result.events?.[0]?.nominal_amount_micro, 8_000);
});

test("active player cannot roll twice before ending the turn", () => {
  const match = createActiveMatch();

  const first_result = match.handleCommand(command({}));
  assert.equal(first_result.accepted, true);

  const second_result = match.handleCommand(
    command({
      seen_revision: match.getRevision()
    })
  );

  assert.equal(second_result.accepted, false);
  if (!second_result.accepted) {
    assert.equal(second_result.reason, "turn_already_rolled");
  }
});

test("unknown command is rejected by the rules adapter", () => {
  const match = createActiveMatch();

  const result = match.handleCommand(
    command({
      type: "request_unknown_action"
    })
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "unknown_command");
  }
});

test("active player can purchase an unowned terrain after rolling onto it", () => {
  const match = createActiveMatchWithRolls([[3, 4]]);
  const roll_result = match.handleCommand(command({}));
  assert.equal(roll_result.accepted, true);

  const result = match.handleCommand(
    command({
      type: "request_purchase_property",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.deepEqual(result.snapshot.terrain_ownership, [
    {
      space_id: "terrain_asuncion_1",
      owner_player_id: "player_1"
    }
  ]);
  assert.equal(result.snapshot.players[0]?.eva_balance, 48);
  assert.equal(result.snapshot.players[1]?.eva_balance, RawTestStartingBalanceEva);
  assert.equal(result.snapshot.pending_rent, null);
  assert.deepEqual(result.snapshot.available_actions, ["request_end_turn"]);
  assert.deepEqual(result.events, [
    {
      match_id: "demo",
      revision: 5,
      event: {
        type: "property_purchased",
        player_id: "player_1",
        space_id: "terrain_asuncion_1",
        price_eva: 2,
        price_micro: 2_000_000
      }
    },
    {
      match_id: "demo",
      revision: 5,
      event: expectedPurchaseDistribution(
        2_000_000,
        "terrain_purchase",
        "terrain_asuncion_1",
        18_750_000
      )
    }
  ]);
});

test("paid room purchases use scaled micro-EVA prices", () => {
  const match = createAveragePaidMatchWithRolls([[3, 4]]);
  const roll_result = match.handleCommand(command({}));
  assert.equal(roll_result.accepted, true);
  if (!roll_result.accepted) {
    return;
  }
  assert.equal(roll_result.snapshot.players[0]?.eva_balance_micro, 400_000);

  const purchase_result = match.handleCommand(command({
    type: "request_purchase_property",
    seen_revision: match.getRevision()
  }));
  assert.equal(purchase_result.accepted, true);
  if (!purchase_result.accepted) {
    return;
  }
  assert.equal(purchase_result.snapshot.players[0]?.eva_balance_micro, 384_000);
  assert.equal(purchase_result.snapshot.players[0]?.eva_balance, 0.384);
  assert.deepEqual(purchase_result.events, [
    {
      match_id: "demo",
      revision: 5,
      event: {
        type: "property_purchased",
        player_id: "player_1",
        space_id: "terrain_asuncion_1",
        price_eva: 0.016,
        price_micro: 16_000
      }
    },
    {
      match_id: "demo",
      revision: 5,
    event: expectedPurchaseDistribution(16_000, "terrain_purchase", "terrain_asuncion_1", 150_000)
    }
  ]);
});

test("active player cannot purchase terrain without enough EVA", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: "test-seed",
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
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
        position: 7,
        status: "active",
        eva_balance: 0.5,
        eva_balance_micro: evaMicroFromDecimal(String(0.5))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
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
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = activeContext(1);

  const result = rules.handleCommand(
    state,
    command({
      type: "request_purchase_property",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "insufficient_eva");
  }
  assert.deepEqual(rules.buildPublicSnapshot(state, context, "client-a").available_actions, ["request_end_turn"]);
});

test("active player cannot purchase before rolling", () => {
  const match = createActiveMatch();

  const result = match.handleCommand(
    command({
      type: "request_purchase_property",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "roll_required");
  }
});

test("active player cannot purchase a non-terrain landing space", () => {
  const match = createActiveMatchWithRolls([[1, 2]]);
  const roll_result = match.handleCommand(command({}));
  assert.equal(roll_result.accepted, true);

  const result = match.handleCommand(
    command({
      type: "request_purchase_property",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "space_not_purchasable");
  }
});

test("active player can purchase an unowned special property after rolling onto it", () => {
  const match = createActiveMatchWithRolls([[1, 2]]);
  const roll_result = match.handleCommand(command({}));
  assert.equal(roll_result.accepted, true);
  if (!roll_result.accepted) {
    return;
  }
  assert.deepEqual(roll_result.snapshot.available_actions, [
    "request_purchase_special_property",
    "request_end_turn"
  ]);

  const result = match.handleCommand(
    command({
      type: "request_purchase_special_property",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.deepEqual(result.snapshot.special_property_ownership, [
    {
      space_id: "special_importer_1",
      owner_player_id: "player_1"
    }
  ]);
  assert.equal(result.snapshot.players[0]?.eva_balance, 45);
  assert.deepEqual(result.snapshot.available_actions, ["request_end_turn"]);
  assert.deepEqual(result.events, [
    {
      match_id: "demo",
      revision: 5,
      event: {
        type: "special_property_purchased",
        player_id: "player_1",
        space_id: "special_importer_1",
        special_property_id: "importer_1",
        price_eva: 5,
        price_micro: 5_000_000
      }
    },
    {
      match_id: "demo",
      revision: 5,
      event: expectedPurchaseDistribution(
        5_000_000,
        "special_property_purchase",
        "special_importer_1",
        18_750_000
      )
    }
  ]);
});

test("active player cannot purchase special property without enough EVA", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: "test-seed",
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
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
        position: 3,
        status: "active",
        eva_balance: 4.5,
        eva_balance_micro: evaMicroFromDecimal(String(4.5))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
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
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = activeContext(1);

  const result = rules.handleCommand(
    state,
    command({
      type: "request_purchase_special_property",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "insufficient_eva");
  }
  assert.deepEqual(rules.buildPublicSnapshot(state, context, "client-a").available_actions, ["request_end_turn"]);
});

test("active player cannot purchase an already-owned special property", () => {
  const match = createActiveMatchWithRolls([[1, 2]]);
  const roll_result = match.handleCommand(command({}));
  assert.equal(roll_result.accepted, true);
  const first_purchase = match.handleCommand(
    command({
      type: "request_purchase_special_property",
      seen_revision: match.getRevision()
    })
  );
  assert.equal(first_purchase.accepted, true);

  const second_purchase = match.handleCommand(
    command({
      type: "request_purchase_special_property",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(second_purchase.accepted, false);
  if (!second_purchase.accepted) {
    assert.equal(second_purchase.reason, "special_property_already_owned");
  }
});

test("active player cannot purchase terrain with the special property command", () => {
  const match = createActiveMatchWithRolls([[3, 4]]);
  const roll_result = match.handleCommand(command({}));
  assert.equal(roll_result.accepted, true);

  const result = match.handleCommand(
    command({
      type: "request_purchase_special_property",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "space_not_special_property");
  }
});

test("active player cannot purchase an already-owned terrain", () => {
  const match = createActiveMatchWithRolls([[3, 4]]);
  const roll_result = match.handleCommand(command({}));
  assert.equal(roll_result.accepted, true);
  const first_purchase = match.handleCommand(
    command({
      type: "request_purchase_property",
      seen_revision: match.getRevision()
    })
  );
  assert.equal(first_purchase.accepted, true);

  const second_purchase = match.handleCommand(
    command({
      type: "request_purchase_property",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(second_purchase.accepted, false);
  if (!second_purchase.accepted) {
    assert.equal(second_purchase.reason, "property_already_owned");
  }
});

test("active player owes rent after landing on another player's terrain", () => {
  const match = createActiveMatchWithRolls([[3, 4], [3, 4]]);
  const owner_roll = match.handleCommand(command({}));
  assert.equal(owner_roll.accepted, true);
  const purchase = match.handleCommand(
    command({
      type: "request_purchase_property",
      seen_revision: match.getRevision()
    })
  );
  assert.equal(purchase.accepted, true);
  const owner_end_turn = match.handleCommand(
    command({
      type: "request_end_turn",
      seen_revision: match.getRevision()
    })
  );
  assert.equal(owner_end_turn.accepted, true);

  const renter_roll = match.handleCommand(
    command({
      client_id: "client-b",
      player_id: "player_2",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(renter_roll.accepted, true);
  if (!renter_roll.accepted) {
    return;
  }
  assert.deepEqual(renter_roll.snapshot.pending_rent, {
    space_id: "terrain_asuncion_1",
    payer_player_id: "player_2",
    owner_player_id: "player_1",
    rent_eva: 1,
    rent_micro: 1_000_000
  });
  assert.deepEqual(renter_roll.snapshot.available_actions, ["request_pay_rent"]);
});

test("active player must pay pending rent before ending the turn", () => {
  const match = createActiveMatchWithRolls([[3, 4], [3, 4]]);
  assert.equal(match.handleCommand(command({})).accepted, true);
  assert.equal(
    match.handleCommand(command({ type: "request_purchase_property", seen_revision: match.getRevision() })).accepted,
    true
  );
  assert.equal(match.handleCommand(command({ type: "request_end_turn", seen_revision: match.getRevision() })).accepted, true);
  assert.equal(
    match.handleCommand(
      command({
        client_id: "client-b",
        player_id: "player_2",
        seen_revision: match.getRevision()
      })
    ).accepted,
    true
  );

  const result = match.handleCommand(
    command({
      type: "request_end_turn",
      client_id: "client-b",
      player_id: "player_2",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "rent_payment_required");
  }
});

test("active player pays pending rent by transferring EVA to the owner", () => {
  const match = createActiveMatchWithRolls([[3, 4], [3, 4]]);
  assert.equal(match.handleCommand(command({})).accepted, true);
  assert.equal(
    match.handleCommand(command({ type: "request_purchase_property", seen_revision: match.getRevision() })).accepted,
    true
  );
  assert.equal(match.handleCommand(command({ type: "request_end_turn", seen_revision: match.getRevision() })).accepted, true);
  assert.equal(
    match.handleCommand(
      command({
        client_id: "client-b",
        player_id: "player_2",
        seen_revision: match.getRevision()
      })
    ).accepted,
    true
  );

  const result = match.handleCommand(
    command({
      type: "request_pay_rent",
      client_id: "client-b",
      player_id: "player_2",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.snapshot.pending_rent, null);
  assert.equal(result.snapshot.players[0]?.eva_balance, 49);
  assert.equal(result.snapshot.players[1]?.eva_balance, 49);
  assert.deepEqual(result.snapshot.available_actions, ["request_end_turn"]);
  assert.deepEqual(result.events, [
    {
      match_id: "demo",
      revision: 8,
      event: {
        type: "rent_paid",
        payer_player_id: "player_2",
        owner_player_id: "player_1",
        space_id: "terrain_asuncion_1",
        rent_eva: 1,
        rent_micro: evaMicroFromDecimal(String(1))
      }
    }
  ]);
});

test("active player cannot pay rent without enough EVA", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: "test-seed",
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 1,
    has_rolled_current_turn: true,
    players: [
      {
        player_id: "player_1",
        position: 7,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      },
      {
        player_id: "player_2",
        position: 7,
        status: "active",
        eva_balance: 0.5,
        eva_balance_micro: evaMicroFromDecimal(String(0.5))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [],
    terrain_developments: [],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: {
      space_id: "terrain_asuncion_1",
      payer_player_id: "player_2",
      owner_player_id: "player_1",
      rent_eva: 1,
      rent_micro: evaMicroFromDecimal(String(1))
    },
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = activeContext(1);

  const result = rules.handleCommand(
    state,
    command({
      type: "request_pay_rent",
      client_id: "client-b",
      player_id: "player_2",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "insufficient_eva");
  }
  assert.deepEqual(rules.buildPublicSnapshot(state, context, "client-b").available_actions, ["request_declare_bankruptcy"]);
});

test("player-creditor insolvency transfers remaining assets without partial payment", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: "test-seed",
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 1,
    has_rolled_current_turn: true,
    players: [
      {
        player_id: "player_1",
        position: 7,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      },
      {
        player_id: "player_2",
        position: 7,
        status: "active",
        eva_balance: 0.5,
        eva_balance_micro: evaMicroFromDecimal(String(0.5))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      },
      {
        space_id: "terrain_caracas_1",
        owner_player_id: "player_2"
      }
    ],
    special_property_ownership: [
      {
        space_id: "special_importer_1",
        owner_player_id: "player_2"
      }
    ],
    terrain_developments: [],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: {
      space_id: "terrain_asuncion_1",
      payer_player_id: "player_2",
      owner_player_id: "player_1",
      rent_eva: 4,
      rent_micro: evaMicroFromDecimal(String(4))
    },
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = activeContext(1);

  const result = rules.handleCommand(
    state,
    command({
      type: "request_declare_bankruptcy",
      client_id: "client-b",
      player_id: "player_2",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.pending_rent, null);
  assert.equal(result.state.has_rolled_current_turn, false);
  assert.equal(result.state.players[0]?.eva_balance, 50.5);
  assert.equal(result.state.players[1]?.eva_balance, 0);
  assert.equal(result.state.players[1]?.status, "game_over");
  assert.deepEqual(result.state.terrain_ownership, [
    {
      space_id: "terrain_asuncion_1",
      owner_player_id: "player_1"
    },
    {
      space_id: "terrain_caracas_1",
      owner_player_id: "player_1"
    }
  ]);
  assert.deepEqual(result.state.special_property_ownership, [
    {
      space_id: "special_importer_1",
      owner_player_id: "player_1"
    }
  ]);
  assert.deepEqual(result.events, [
    {
      type: "player_eliminated",
      player_id: "player_2",
      creditor_player_id: "player_1",
      reason: "insufficient_rent",
      space_id: "terrain_asuncion_1",
      unpaid_rent_eva: 4,
      unpaid_rent_micro: 4_000_000,
      transferred_balance_eva: 0.5,
      transferred_balance_micro: 500_000,
      transferred_space_ids: ["terrain_caracas_1"],
      transferred_special_property_space_ids: ["special_importer_1"],
      transferred_development_space_ids: [],
      transferred_order_ids: [],
      next_player_id: "player_1"
    },
    {
      type: "final_prizes_settled",
      match_id: "demo",
      player_count: 2,
      total_final_prize_fund_micro: 0,
      total_final_prize_fund_eva: 0,
      locked_final_prize_fund_micro: 0,
      remaining_bank_reserve_micro: 0,
      unawarded_jackpot_micro: 0,
      referral_balance_micro: 0,
      burned_eva_micro: 0,
      standings: [
        {
          rank: 1,
          player_id: "player_1",
          gameplay_balance_micro: 50_500_000,
          gameplay_balance_eva: 50.5,
          prize_award_micro: 0,
          prize_award_eva: 0,
          total_due_micro: 50_500_000,
          total_due_eva: 50.5
        },
        {
          rank: 2,
          player_id: "player_2",
          gameplay_balance_micro: 0,
          gameplay_balance_eva: 0,
          prize_award_micro: 0,
          prize_award_eva: 0,
          total_due_micro: 0,
          total_due_eva: 0
        }
      ],
      reason: "last_player_standing"
    },
    {
      type: "game_ended",
      winner_player_id: "player_1",
      reason: "last_player_standing"
    }
  ]);

  const owner_snapshot = rules.buildPublicSnapshot(result.state, context, "client-a");
  assert.equal(owner_snapshot.active_player_id, "player_1");
  assert.deepEqual(owner_snapshot.available_actions, []);
});

test("emergency liquidation pays rent and matches turn-timeout resolution", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: "test-seed",
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 800_000,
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
        position: 7,
        status: "active",
        eva_balance: 0.2,
        eva_balance_micro: 200_000
      },
      {
        player_id: "player_2",
        position: 7,
        status: "active",
        eva_balance: 50,
        eva_balance_micro: 50_000_000
      }
    ],
    card_decks: [],
    terrain_ownership: [
      { space_id: "terrain_caracas_1", owner_player_id: "player_1" },
      { space_id: "terrain_asuncion_1", owner_player_id: "player_2" }
    ],
    special_property_ownership: [],
    terrain_developments: [{
      space_id: "terrain_caracas_1",
      level: 1,
      has_container: true,
      machine_lot_count: 0
    }],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: {
      space_id: "terrain_asuncion_1",
      payer_player_id: "player_1",
      owner_player_id: "player_2",
      rent_eva: 1,
      rent_micro: 1_000_000
    },
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = activeContext(1);

  const explicit = rules.handleCommand(
    state,
    command({ type: "request_resolve_insolvency", seen_revision: context.revision }),
    context
  );
  const timed_out = rules.handleTurnTimeout(state);

  assert.equal(explicit.accepted, true);
  assert.equal(timed_out.accepted, true);
  if (!explicit.accepted || !timed_out.accepted) {
    return;
  }
  for (const result of [explicit, timed_out]) {
    assert.equal(monetaryTotal(result.state), monetaryTotal(state));
    assert.equal(result.state.players[0]?.eva_balance_micro, 0);
    assert.equal(result.state.players[1]?.eva_balance_micro, 51_000_000);
    assert.equal(result.state.bank_reserve_micro, 0);
    assert.deepEqual(result.state.terrain_developments, []);
    assert.deepEqual(result.state.terrain_ownership, state.terrain_ownership);
    assert.equal(result.state.pending_rent, null);
    assert.equal(
      result.events?.some((event) => event.type === "emergency_liquidation_completed"),
      true
    );
    assert.equal(result.events?.some((event) => event.type === "rent_paid"), true);
    const event_types = result.events?.map((event) => event.type) ?? [];
    assert.equal(
      event_types.indexOf("emergency_liquidation_completed") > event_types.indexOf("rent_paid"),
      true
    );
    assert.equal(result.events?.at(-1)?.type, "emergency_liquidation_completed");
  }
});

test("emergency liquidation pays a negative card back into the operational reserve", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: "test-seed",
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 1_800_000,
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
        position: 12,
        status: "active",
        eva_balance: 0.2,
        eva_balance_micro: 200_000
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
    special_property_ownership: [{
      space_id: "special_importer_1",
      owner_player_id: "player_1"
    }],
    terrain_developments: [],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: {
      deck_id: "destiny",
      card_id: "destiny_operating_tax",
      player_id: "player_1",
      space_id: "destiny_1",
      effect: {
        type: "eva_delta",
        amount_eva: -2,
        amount_micro: -2_000_000
      }
    },
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = activeContext(1);

  const result = rules.handleCommand(
    state,
    command({ type: "request_resolve_insolvency", seen_revision: context.revision }),
    context
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.players[0]?.status, "active");
  assert.equal(result.state.players[0]?.eva_balance_micro, 0);
  assert.deepEqual(result.state.special_property_ownership, []);
  assert.equal(result.state.referral_balance_micro, 0);
  assert.equal(result.state.burned_eva_micro, 0);
  assert.equal(result.state.jackpot_balance_micro, 0);
  assert.equal(result.state.final_prize_fund_micro, 0);
  assert.equal(result.state.bank_reserve_micro, 2_000_000);
  assert.equal(result.state.pending_card_resolution, null);
  assert.equal(monetaryTotal(result.state), monetaryTotal(state));
  assert.equal(result.events?.at(-1)?.type, "emergency_liquidation_completed");
});

test("owner landing on their own terrain does not create pending rent", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: "test-seed",
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 0,
    has_rolled_current_turn: false,
    players: [
      {
        player_id: "player_1",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [],
    terrain_developments: [],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = {
    match_id: "demo",
    phase: "active",
    revision: 1,
    players: [
      {
        player_id: "player_1",
        client_id: "client-a",
        seat_index: 0,
        connected: true
      },
      {
        player_id: "player_2",
        client_id: "client-b",
        seat_index: 1,
        connected: true
      }
    ],
    spectators: [],
    turn_deadline_at: null
  };

  const result = rules.handleCommand(
    {
      ...state,
      random_seed: seedForRolls([[3, 4]])
    },
    command({
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  const snapshot = rules.buildPublicSnapshot(result.state, context, "client-a");
  assert.equal(snapshot.pending_rent, null);
  assert.deepEqual(snapshot.available_actions, ["request_end_turn"]);
});

test("player can order owned terrain development and pays importer commission", () => {
  const rules = new EvanopolisRulesAdapter();
  const context: MatchContext = activeContext(6);
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: seedForRolls([[3, 4]]),
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 1,
    has_rolled_current_turn: false,
    players: [
      {
        player_id: "player_1",
        position: 7,
        status: "active",
        eva_balance: 48,
        eva_balance_micro: evaMicroFromDecimal(String(48))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: 45,
        eva_balance_micro: evaMicroFromDecimal(String(45))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [
      {
        space_id: "special_importer_1",
        owner_player_id: "player_2"
      }
    ],
    terrain_developments: [],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };

  const order_result = rules.handleCommand(
    state,
    command({
      type: "request_order_development",
      seen_revision: context.revision,
      payload: {
        space_id: "terrain_asuncion_1"
      }
    }),
    context
  );

  assert.equal(order_result.accepted, true);
  if (!order_result.accepted) {
    return;
  }
  assert.equal(order_result.state.players[0]?.eva_balance, 46);
  assert.equal(order_result.state.players[1]?.eva_balance, 45.2);
  assert.deepEqual(order_result.state.development_orders, [
    {
      order_id: "order_1",
      player_id: "player_1",
      space_id: "terrain_asuncion_1",
      development_kind: "container",
      price_eva: 2,
      price_micro: 2_000_000,
      target_level: 1,
      created_revision: 7
    }
  ]);
  assert.deepEqual(order_result.state.terrain_developments, []);
  assert.deepEqual(order_result.events, [
    {
      type: "development_ordered",
      player_id: "player_1",
      order_id: "order_1",
      space_id: "terrain_asuncion_1",
      development_kind: "container",
      price_eva: 2,
      price_micro: 2_000_000,
      target_level: 1
    },
    {
      type: "special_property_commission_collected",
      player_id: "player_2",
      source_player_id: "player_1",
      order_id: "order_1",
      space_id: "terrain_asuncion_1",
      amount_eva: 0.2,
      amount_micro: 200_000,
      commission_rate: 0.1
    },
    expectedPurchaseDistribution(1_800_000, "development_order", "order_1")
  ]);
});

test("custom-ticket development preserves the remainder after importer commission", () => {
  const rules = new EvanopolisRulesAdapter();
  const context: MatchContext = activeContext(6);
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: seedForRolls([[3, 4]]),
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: 0.01,
    entry_fee_tier: "custom",
    ticket_micro: 10_000,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: 10_000,
    player_starting_balance_micro: 8_000,
    raw_eva_scale_micro: 160,
    jackpot_balance_micro: 2_000,
    bank_reserve_micro: 2_000,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 1,
    has_rolled_current_turn: false,
    players: [
      {
        player_id: "player_1",
        position: 7,
        status: "active",
        eva_balance: 0.008,
        eva_balance_micro: 8_000
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: 0.008,
        eva_balance_micro: 8_000
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [
      {
        space_id: "special_importer_1",
        owner_player_id: "player_2"
      }
    ],
    terrain_developments: [],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };

  const order_result = rules.handleCommand(
    state,
    command({
      type: "request_order_development",
      seen_revision: context.revision,
      payload: {
        space_id: "terrain_asuncion_1"
      }
    }),
    context
  );

  assert.equal(order_result.accepted, true);
  if (!order_result.accepted) {
    return;
  }
  assert.equal(order_result.state.players[0]?.eva_balance_micro, 7_680);
  assert.equal(order_result.state.players[1]?.eva_balance_micro, 8_032);
  assert.equal(order_result.state.referral_balance_micro, 86);
  assert.equal(order_result.state.burned_eva_micro, 28);
  assert.equal(order_result.state.jackpot_balance_micro, 2_028);
  assert.equal(order_result.state.bank_reserve_micro, 2_000);
  assert.equal(order_result.state.final_prize_fund_micro, 146);
  assert.deepEqual(
    order_result.events?.[2],
    expectedPurchaseDistribution(288, "development_order", "order_1", 2_000)
  );
});

test("player can still order owned terrain development without importer ownership", () => {
  const rules = new EvanopolisRulesAdapter();
  const context: MatchContext = activeContext(6);
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: seedForRolls([[3, 4]]),
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 1,
    has_rolled_current_turn: false,
    players: [
      {
        player_id: "player_1",
        position: 7,
        status: "active",
        eva_balance: 48,
        eva_balance_micro: evaMicroFromDecimal(String(48))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: 45,
        eva_balance_micro: evaMicroFromDecimal(String(45))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [],
    terrain_developments: [],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };

  const order_result = rules.handleCommand(
    state,
    command({
      type: "request_order_development",
      seen_revision: context.revision,
      payload: {
        space_id: "terrain_asuncion_1"
      }
    }),
    context
  );

  assert.equal(order_result.accepted, true);
  if (!order_result.accepted) {
    return;
  }
  assert.equal(order_result.state.players[0]?.eva_balance, 46);
  assert.equal(order_result.state.players[1]?.eva_balance, 45);
  assert.deepEqual(order_result.events, [
    {
      type: "development_ordered",
      player_id: "player_1",
      order_id: "order_1",
      space_id: "terrain_asuncion_1",
      development_kind: "container",
      price_eva: 2,
      price_micro: 2_000_000,
      target_level: 1
    },
    expectedPurchaseDistribution(2_000_000, "development_order", "order_1")
  ]);
});

test("owning both importers raises development commission to 20 percent", () => {
  const rules = new EvanopolisRulesAdapter();
  const context: MatchContext = activeContext(6);
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: seedForRolls([[3, 4]]),
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 1,
    has_rolled_current_turn: false,
    players: [
      {
        player_id: "player_1",
        position: 7,
        status: "active",
        eva_balance: 48,
        eva_balance_micro: evaMicroFromDecimal(String(48))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: 40,
        eva_balance_micro: evaMicroFromDecimal(String(40))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [
      {
        space_id: "special_importer_1",
        owner_player_id: "player_2"
      },
      {
        space_id: "special_importer_2",
        owner_player_id: "player_2"
      }
    ],
    terrain_developments: [],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };

  const order_result = rules.handleCommand(
    state,
    command({
      type: "request_order_development",
      seen_revision: context.revision,
      payload: {
        space_id: "terrain_asuncion_1"
      }
    }),
    context
  );

  assert.equal(order_result.accepted, true);
  if (!order_result.accepted) {
    return;
  }
  assert.equal(order_result.state.players[1]?.eva_balance, 40.4);
  assert.deepEqual(order_result.events?.[1], {
    type: "special_property_commission_collected",
    player_id: "player_2",
    source_player_id: "player_1",
    order_id: "order_1",
    space_id: "terrain_asuncion_1",
    amount_eva: 0.4,
    amount_micro: 400_000,
    commission_rate: 0.2
  });
  assert.deepEqual(
    order_result.events?.[2],
    expectedPurchaseDistribution(1_600_000, "development_order", "order_1")
  );
  assert.equal(order_result.state.bank_reserve_micro, 0);
  assert.equal(order_result.state.final_prize_fund_micro, 800_000);
  assert.equal(order_result.state.jackpot_balance_micro, 160_000);
});

test("player cannot order terrain development during their own turn", () => {
  const match = createActiveMatchWithRolls([[3, 4]]);

  assert.equal(match.handleCommand(command({})).accepted, true);
  assert.equal(match.handleCommand(command({
    type: "request_purchase_property",
    seen_revision: match.getRevision()
  })).accepted, true);

  const result = match.handleCommand(command({
    type: "request_order_development",
    seen_revision: match.getRevision(),
    payload: {
      space_id: "terrain_asuncion_1"
    }
  }));

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "development_only_between_turns");
  }
});

test("development ordering allows two distinct pending terrains between turns", () => {
  const rules = new EvanopolisRulesAdapter();
  const context = activeContext(6);
  const state: EvanopolisMatchState = {
    ...stateReadyToRollAt(0, "development-window"),
    active_player_index: 1,
    terrain_ownership: [
      { space_id: "terrain_asuncion_1", owner_player_id: "player_1" },
      { space_id: "terrain_asuncion_2", owner_player_id: "player_1" },
      { space_id: "terrain_asuncion_3", owner_player_id: "player_1" }
    ]
  };
  const order = (order_state: EvanopolisMatchState, space_id: string) => rules.handleCommand(
    order_state,
    command({
      type: "request_order_development",
      seen_revision: context.revision,
      payload: { space_id }
    }),
    context
  );

  const first = order(state, "terrain_asuncion_1");
  assert.equal(first.accepted, true);
  if (!first.accepted) {
    return;
  }

  const duplicate = order(first.state, "terrain_asuncion_1");
  assert.equal(duplicate.accepted, false);
  if (!duplicate.accepted) {
    assert.equal(duplicate.reason, "development_order_already_pending");
  }

  const second = order(first.state, "terrain_asuncion_2");
  assert.equal(second.accepted, true);
  if (!second.accepted) {
    return;
  }

  const third = order(second.state, "terrain_asuncion_3");
  assert.equal(third.accepted, false);
  if (!third.accepted) {
    assert.equal(third.reason, "development_order_limit_reached");
  }
});

test("two orders may target the player's only developable terrain", () => {
  const rules = new EvanopolisRulesAdapter();
  const context = activeContext(6);
  const state: EvanopolisMatchState = {
    ...stateReadyToRollAt(0, "single-development-terrain"),
    active_player_index: 1,
    terrain_ownership: [
      { space_id: "terrain_asuncion_1", owner_player_id: "player_1" },
      { space_id: "terrain_asuncion_2", owner_player_id: "player_1" }
    ],
    terrain_developments: [{
      space_id: "terrain_asuncion_2",
      level: 5,
      has_container: true,
      machine_lot_count: 4
    }]
  };
  const order = (order_state: EvanopolisMatchState) => rules.handleCommand(
    order_state,
    command({
      type: "request_order_development",
      seen_revision: context.revision,
      payload: { space_id: "terrain_asuncion_1" }
    }),
    context
  );

  const first = order(state);
  assert.equal(first.accepted, true);
  if (!first.accepted) {
    return;
  }
  const second = order(first.state);
  assert.equal(second.accepted, true);
  if (!second.accepted) {
    return;
  }
  assert.deepEqual(
    second.state.development_orders.map((development_order) => development_order.target_level),
    [1, 2]
  );

  const third = order(second.state);
  assert.equal(third.accepted, false);
  if (!third.accepted) {
    assert.equal(third.reason, "development_order_limit_reached");
  }
});

test("development ordering is unavailable before rolling on the player's own turn", () => {
  const rules = new EvanopolisRulesAdapter();
  const context = activeContext(6);
  const state: EvanopolisMatchState = {
    ...stateReadyToRollAt(0, "development-own-turn"),
    terrain_ownership: [{ space_id: "terrain_asuncion_1", owner_player_id: "player_1" }]
  };

  const result = rules.handleCommand(
    state,
    command({
      type: "request_order_development",
      seen_revision: context.revision,
      payload: { space_id: "terrain_asuncion_1" }
    }),
    context
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "development_only_between_turns");
  }
});

test("paid development orders are delivered automatically when the owner turn starts", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: "test-seed",
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 2,
    has_rolled_current_turn: true,
    players: [
      {
        player_id: "player_1",
        position: 7,
        status: "active",
        eva_balance: 48,
        eva_balance_micro: evaMicroFromDecimal(String(48))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      },
      {
        player_id: "player_3",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [],
    terrain_developments: [],
    development_orders: [
      {
        order_id: "order_1",
        player_id: "player_1",
        space_id: "terrain_asuncion_1",
        development_kind: "container",
        price_eva: 2,
        price_micro: evaMicroFromDecimal(String(2)),
        target_level: 1,
        created_revision: 1
      }
    ],
    next_development_order_index: 2,
    pending_rent: null,
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = {
    match_id: "demo",
    phase: "active",
    revision: 1,
    players: [
      {
        player_id: "player_1",
        client_id: "client-a",
        seat_index: 0,
        connected: true
      },
      {
        player_id: "player_2",
        client_id: "client-b",
        seat_index: 1,
        connected: true
      },
      {
        player_id: "player_3",
        client_id: "client-c",
        seat_index: 2,
        connected: true
      }
    ],
    spectators: [],
    turn_deadline_at: null
  };

  const result = rules.handleCommand(
    state,
    command({
      type: "request_end_turn",
      client_id: "client-c",
      player_id: "player_3",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.active_player_index, 0);
  assert.deepEqual(result.state.development_orders, []);
  assert.deepEqual(result.state.terrain_developments, [
    {
      space_id: "terrain_asuncion_1",
      level: 1,
      has_container: true,
      machine_lot_count: 0
    }
  ]);
  assert.deepEqual(result.events, [
    {
      type: "turn_ended",
      player_id: "player_3",
      next_player_id: "player_1"
    },
    {
      type: "development_order_delivered",
      player_id: "player_1",
      order_id: "order_1",
      space_id: "terrain_asuncion_1",
      from_level: 0,
      to_level: 1,
      development_kind: "container",
      price_eva: 2,
      price_micro: 2_000_000,
      rent_eva: 2.4,
      rent_micro: evaMicroFromDecimal(String(2.4))
    }
  ]);
});

test("delivered terrain development increases future rent", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: seedForRolls([[3, 4]]),
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 1,
    has_rolled_current_turn: false,
    players: [
      {
        player_id: "player_1",
        position: 7,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [],
    terrain_developments: [
      {
        space_id: "terrain_asuncion_1",
        level: 1,
        has_container: true,
        machine_lot_count: 0
      }
    ],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = activeContext(1);

  const result = rules.handleCommand(
    state,
    command({
      client_id: "client-b",
      player_id: "player_2",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  const snapshot = rules.buildPublicSnapshot(result.state, context, "client-b");
  assert.equal(snapshot.pending_rent?.rent_eva, 2.4);
});

test("special property rent bonuses increase future rent", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: seedForRolls([[3, 4]]),
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 1,
    has_rolled_current_turn: false,
    players: [
      {
        player_id: "player_1",
        position: 7,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [
      {
        space_id: "special_substation_1",
        owner_player_id: "player_1"
      },
      {
        space_id: "special_substation_2",
        owner_player_id: "player_1"
      },
      {
        space_id: "special_private_workshop",
        owner_player_id: "player_1"
      },
      {
        space_id: "special_cooling_plant",
        owner_player_id: "player_1"
      }
    ],
    terrain_developments: [
      {
        space_id: "terrain_asuncion_1",
        level: 1,
        has_container: true,
        machine_lot_count: 0
      }
    ],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = activeContext(1);

  const result = rules.handleCommand(
    state,
    command({
      client_id: "client-b",
      player_id: "player_2",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  const snapshot = rules.buildPublicSnapshot(result.state, context, "client-b");
  assert.equal(snapshot.pending_rent?.rent_eva, 3.6);
});

test("owning all city terrain at level 5 doubles rent", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: seedForRolls([[3, 4]]),
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 1,
    has_rolled_current_turn: false,
    players: [
      {
        player_id: "player_1",
        position: 7,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      },
      {
        space_id: "terrain_asuncion_2",
        owner_player_id: "player_1"
      },
      {
        space_id: "terrain_asuncion_3",
        owner_player_id: "player_1"
      },
      {
        space_id: "terrain_asuncion_4",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [],
    terrain_developments: [
      {
        space_id: "terrain_asuncion_1",
        level: 5,
        has_container: true,
        machine_lot_count: 4
      },
      {
        space_id: "terrain_asuncion_2",
        level: 5,
        has_container: true,
        machine_lot_count: 4
      },
      {
        space_id: "terrain_asuncion_3",
        level: 5,
        has_container: true,
        machine_lot_count: 4
      },
      {
        space_id: "terrain_asuncion_4",
        level: 5,
        has_container: true,
        machine_lot_count: 4
      }
    ],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = activeContext(1);

  const result = rules.handleCommand(
    state,
    command({
      client_id: "client-b",
      player_id: "player_2",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  const snapshot = rules.buildPublicSnapshot(result.state, context, "client-b");
  assert.equal(snapshot.pending_rent?.rent_eva, 16);
});

test("special rent bonuses stack with full city level 5 monopoly", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: seedForRolls([[3, 4]]),
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 1,
    has_rolled_current_turn: false,
    players: [
      {
        player_id: "player_1",
        position: 7,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      }
    ],
    card_decks: [],
    terrain_ownership: [
      {
        space_id: "terrain_asuncion_1",
        owner_player_id: "player_1"
      },
      {
        space_id: "terrain_asuncion_2",
        owner_player_id: "player_1"
      },
      {
        space_id: "terrain_asuncion_3",
        owner_player_id: "player_1"
      },
      {
        space_id: "terrain_asuncion_4",
        owner_player_id: "player_1"
      }
    ],
    special_property_ownership: [
      {
        space_id: "special_substation_1",
        owner_player_id: "player_1"
      },
      {
        space_id: "special_substation_2",
        owner_player_id: "player_1"
      }
    ],
    terrain_developments: [
      {
        space_id: "terrain_asuncion_1",
        level: 5,
        has_container: true,
        machine_lot_count: 4
      },
      {
        space_id: "terrain_asuncion_2",
        level: 5,
        has_container: true,
        machine_lot_count: 4
      },
      {
        space_id: "terrain_asuncion_3",
        level: 5,
        has_container: true,
        machine_lot_count: 4
      },
      {
        space_id: "terrain_asuncion_4",
        level: 5,
        has_container: true,
        machine_lot_count: 4
      }
    ],
    development_orders: [],
    next_development_order_index: 1,
    pending_rent: null,
    pending_card_resolution: null,
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = activeContext(1);

  const result = rules.handleCommand(
    state,
    command({
      client_id: "client-b",
      player_id: "player_2",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  const snapshot = rules.buildPublicSnapshot(result.state, context, "client-b");
  assert.equal(snapshot.pending_rent?.rent_eva, 20.8);
});

function activeContext(revision: number): MatchContext {
  return {
    match_id: "demo",
    phase: "active",
    revision,
    players: [
      {
        player_id: "player_1",
        client_id: "client-a",
        seat_index: 0,
        connected: true
      },
      {
        player_id: "player_2",
        client_id: "client-b",
        seat_index: 1,
        connected: true
      }
    ],
    spectators: [],
    turn_deadline_at: null
  };
}

function stateReadyToRollAt(position: number, random_seed: string): EvanopolisMatchState {
  return {
    match_id: "demo",
    random_seed,
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
    raw_eva_scale_micro: 1_000_000,
    jackpot_balance_micro: 0,
    bank_reserve_micro: 0,
    final_prize_fund_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0,
    elimination_order: [],
    final_settlement: null,
    active_player_index: 0,
    has_rolled_current_turn: false,
    players: [
      {
        player_id: "player_1",
        position,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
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
    jailed_player_ids: [],
    dice: null
  };
}

test("turn timeout automatically rolls before advancing an unplayed turn", () => {
  const rules = new EvanopolisRulesAdapter();
  const state = stateReadyToRollAt(0, seedForRolls([[3, 4]]));
  const result = rules.handleTurnTimeout(state);

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.active_player_index, 1);
  assert.notEqual(result.state.players[0]?.position, state.players[0]?.position);
  assert.equal(result.state.players[0]?.eva_balance_micro, state.players[0]?.eva_balance_micro);
  assert.deepEqual(result.events?.map((event) => event.type), [
    "turn_timed_out",
    "dice_rolled",
    "turn_ended"
  ]);
});

test("automatic timeout roll resolves landing rent before advancing", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    ...stateReadyToRollAt(0, seedForRolls([[3, 4]])),
    terrain_ownership: [{
      space_id: "terrain_asuncion_1",
      owner_player_id: "player_2"
    }]
  };

  const result = rules.handleTurnTimeout(state);

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.active_player_index, 1);
  assert.equal(result.state.players[0]?.position, 7);
  assert.equal(result.state.players[0]?.eva_balance_micro, 49_000_000);
  assert.equal(result.state.players[1]?.eva_balance_micro, 51_000_000);
  assert.deepEqual(result.events?.map((event) => event.type), [
    "turn_timed_out",
    "dice_rolled",
    "rent_paid",
    "turn_ended"
  ]);
});

test("turn timeout pays an affordable pending rent before advancing", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    ...stateReadyToRollAt(7, "turn-rent"),
    pending_rent: {
      space_id: "terrain_asuncion_1",
      payer_player_id: "player_1",
      owner_player_id: "player_2",
      rent_eva: 1,
      rent_micro: 1_000_000
    }
  };

  const result = rules.handleTurnTimeout(state);
  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.pending_rent, null);
  assert.equal(result.state.active_player_index, 1);
  assert.equal(result.state.players[0]?.eva_balance_micro, state.players[0]!.eva_balance_micro - 1_000_000);
  assert.equal(result.state.players[1]?.eva_balance_micro, state.players[1]!.eva_balance_micro + 1_000_000);
  assert.deepEqual(result.events?.map((event) => event.type).slice(0, 3), [
    "turn_timed_out",
    "rent_paid",
    "turn_ended"
  ]);
});

test("turn timeout resolves an affordable card before advancing", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    ...stateReadyToRollAt(12, "turn-card"),
    has_rolled_current_turn: true,
    pending_card_resolution: {
      deck_id: "destiny",
      card_id: "destiny_operating_tax",
      player_id: "player_1",
      space_id: "destiny_1",
      effect: {
        type: "eva_delta",
        amount_eva: -2,
        amount_micro: -2_000_000
      }
    }
  };

  const result = rules.handleTurnTimeout(state);
  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.pending_card_resolution, null);
  assert.equal(result.state.active_player_index, 1);
  assert.equal(result.state.players[0]?.eva_balance_micro, state.players[0]!.eva_balance_micro - 2_000_000);
  assert.deepEqual(result.events?.map((event) => event.type).slice(0, 3), [
    "turn_timed_out",
    "card_resolved",
    "bank_reserve_replenished"
  ]);
  assert.equal(result.events?.some((event) => event.type === "turn_ended"), true);
});

test("turn timeout applies game over when a mandatory rent is unaffordable", () => {
  const rules = new EvanopolisRulesAdapter();
  const base_state = stateReadyToRollAt(7, "turn-game-over");
  const state: EvanopolisMatchState = {
    ...base_state,
    has_rolled_current_turn: true,
    players: base_state.players.map((player, index) => index === 0
      ? { ...player, eva_balance: 0, eva_balance_micro: 0 }
      : player),
    pending_rent: {
      space_id: "terrain_asuncion_1",
      payer_player_id: "player_1",
      owner_player_id: "player_2",
      rent_eva: 1,
      rent_micro: 1_000_000
    }
  };

  const result = rules.handleTurnTimeout(state);
  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.state.players[0]?.status, "game_over");
  assert.equal(result.state.pending_rent, null);
  assert.equal(result.events?.some((event) => event.type === "player_eliminated"), true);
  assert.equal(result.events?.some((event) => event.type === "game_ended"), true);
});

test("non-active player cannot purchase after active player rolls", () => {
  const match = createActiveMatchWithRolls([[3, 4]]);
  const roll_result = match.handleCommand(command({}));
  assert.equal(roll_result.accepted, true);

  const result = match.handleCommand(
    command({
      type: "request_purchase_property",
      client_id: "client-b",
      player_id: "player_2",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(result.accepted, false);
  if (!result.accepted) {
    assert.equal(result.reason, "not_active_player");
  }
});

test("ending a turn advances the active player", () => {
  const match = createActiveMatchWithRolls([[3, 4]]);
  match.handleCommand(command({}));

  const result = match.handleCommand(
    command({
      type: "request_end_turn",
      seen_revision: match.getRevision()
    })
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  assert.equal(result.snapshot.active_player_id, "player_2");
  assert.deepEqual(result.snapshot.available_actions, []);
  assert.deepEqual(result.events, [
    {
      match_id: "demo",
      revision: 5,
      event: {
        type: "turn_ended",
        player_id: "player_1",
        next_player_id: "player_2"
      }
    }
  ]);
});

test("ending a turn skips players who are game over", () => {
  const rules = new EvanopolisRulesAdapter();
  const state: EvanopolisMatchState = {
    match_id: "demo",
    random_seed: "test-seed",
    dice_roll_count: 0,
    jackpot_draw_count: 0,
    ticket_eva: RawTestStartingBalanceEva,
    entry_fee_tier: "custom",
    ticket_micro: RawTestStartingBalanceMicro,
    admission_referral_micro_per_player: 0,
    game_pool_micro_per_player: RawTestStartingBalanceMicro,
    player_starting_balance_micro: RawTestStartingBalanceMicro,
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
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
      },
      {
        player_id: "player_2",
        position: 0,
        status: "game_over",
        eva_balance: 0,
        eva_balance_micro: evaMicroFromDecimal(String(0))
      },
      {
        player_id: "player_3",
        position: 0,
        status: "active",
        eva_balance: RawTestStartingBalanceEva,
        eva_balance_micro: evaMicroFromDecimal(String(RawTestStartingBalanceEva))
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
    jailed_player_ids: [],
    dice: null
  };
  const context: MatchContext = {
    match_id: "demo",
    phase: "active",
    revision: 1,
    players: [
      {
        player_id: "player_1",
        client_id: "client-a",
        seat_index: 0,
        connected: true
      },
      {
        player_id: "player_2",
        client_id: "client-b",
        seat_index: 1,
        connected: true
      },
      {
        player_id: "player_3",
        client_id: "client-c",
        seat_index: 2,
        connected: true
      }
    ],
    spectators: [],
    turn_deadline_at: null
  };

  const result = rules.handleCommand(
    state,
    command({
      type: "request_end_turn",
      seen_revision: context.revision
    }),
    context
  );

  assert.equal(result.accepted, true);
  if (!result.accepted) {
    return;
  }
  const snapshot = rules.buildPublicSnapshot(result.state, context, "client-c");
  assert.equal(snapshot.active_player_id, "player_3");
  assert.deepEqual(snapshot.available_actions, ["request_roll"]);
  assert.deepEqual(result.events, [
    {
      type: "turn_ended",
      player_id: "player_1",
      next_player_id: "player_3"
    }
  ]);
});
