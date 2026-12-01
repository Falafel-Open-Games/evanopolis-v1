import assert from "node:assert/strict";
import test from "node:test";
import { createFinalSettlement, prizeAwards } from "../../src/evanopolis-rules/final-settlement.js";
import type { EvanopolisPlayerState } from "../../src/evanopolis-rules/evanopolis-state.js";

test("three-player settlement ranks reverse elimination order and allocates 50/30/20", () => {
  const settlement = createFinalSettlement(
    "three-player",
    players(["game_over", "active", "game_over"], [0, 52_400, 0]),
    ["player_1", "player_3"],
    {
      locked_final_prize_fund_micro: 648_800,
      remaining_bank_reserve_micro: 0,
      unawarded_jackpot_micro: 279_760,
      referral_balance_micro: 389_280,
      burned_eva_micro: 129_760
    }
  );

  assert.equal(settlement.total_final_prize_fund_micro, 928_560);
  assert.deepEqual(settlement.standings, [
    standing(1, "player_2", 52_400, 464_280),
    standing(2, "player_3", 0, 278_568),
    standing(3, "player_1", 0, 185_712)
  ]);
});

test("two-player settlement allocates 60/40 and gives the indivisible remainder to first", () => {
  const settlement = createFinalSettlement(
    "two-player",
    players(["game_over", "active"], [0, 7]),
    ["player_1"],
    {
      locked_final_prize_fund_micro: 10,
      remaining_bank_reserve_micro: 0,
      unawarded_jackpot_micro: 1,
      referral_balance_micro: 0,
      burned_eva_micro: 0
    }
  );

  assert.deepEqual(settlement.standings, [
    standing(1, "player_2", 7, 7),
    standing(2, "player_1", 0, 4)
  ]);
});

test("four-player ranking includes zero-award positions and conserves every fund", () => {
  const settlement = createFinalSettlement(
    "four-player",
    players(["game_over", "game_over", "active", "game_over"], [0, 0, 5, 0]),
    ["player_2", "player_4", "player_1"],
    {
      locked_final_prize_fund_micro: 3,
      remaining_bank_reserve_micro: 4,
      unawarded_jackpot_micro: 2,
      referral_balance_micro: 1,
      burned_eva_micro: 1
    }
  );

  assert.deepEqual(settlement.standings.map((standing_value) => standing_value.player_id), [
    "player_3",
    "player_1",
    "player_4",
    "player_2"
  ]);
  assert.deepEqual(settlement.standings.map((standing_value) => standing_value.prize_award_micro), [
    6,
    2,
    1,
    0
  ]);
  assert.equal(
    settlement.standings.reduce((total, standing_value) => total + standing_value.prize_award_micro, 0),
    settlement.total_final_prize_fund_micro
  );
});

test("six-player settlement ranks every player while awarding only the top three", () => {
  const settlement = createFinalSettlement(
    "six-player",
    players(
      ["game_over", "active", "game_over", "game_over", "game_over", "game_over"],
      [0, 25, 0, 0, 0, 0]
    ),
    ["player_4", "player_1", "player_6", "player_3", "player_5"],
    {
      locked_final_prize_fund_micro: 503,
      remaining_bank_reserve_micro: 300,
      unawarded_jackpot_micro: 198,
      referral_balance_micro: 200,
      burned_eva_micro: 100
    }
  );

  assert.deepEqual(settlement.standings.map((standing_value) => standing_value.player_id), [
    "player_2",
    "player_5",
    "player_3",
    "player_6",
    "player_1",
    "player_4"
  ]);
  assert.deepEqual(settlement.standings.map((standing_value) => standing_value.prize_award_micro), [
    501,
    300,
    200,
    0,
    0,
    0
  ]);
  assert.equal(
    settlement.standings.reduce((total, standing_value) => total + standing_value.prize_award_micro, 0),
    1_001
  );
});

test("settlement rejects incomplete or duplicate elimination history", () => {
  const final_players = players(["game_over", "active", "game_over"], [0, 0, 0]);
  const funds = {
    locked_final_prize_fund_micro: 0,
    remaining_bank_reserve_micro: 0,
    unawarded_jackpot_micro: 0,
    referral_balance_micro: 0,
    burned_eva_micro: 0
  };
  assert.throws(
    () => createFinalSettlement("missing", final_players, ["player_1"], funds),
    /every eliminated player/
  );
  assert.throws(
    () => createFinalSettlement("duplicate", final_players, ["player_1", "player_1"], funds),
    /must not contain duplicate/
  );
  assert.throws(() => prizeAwards(-1, 3), /Invalid final prize fund/);
});

function players(
  statuses: readonly ("active" | "game_over")[],
  balances: readonly number[]
): EvanopolisPlayerState[] {
  return statuses.map((status, index) => ({
    player_id: `player_${index + 1}`,
    position: 0,
    status,
    eva_balance_micro: balances[index] ?? 0,
    eva_balance: (balances[index] ?? 0) / 1_000_000
  }));
}

function standing(rank: number, player_id: string, balance: number, award: number) {
  return {
    rank,
    player_id,
    gameplay_balance_micro: balance,
    gameplay_balance_eva: balance / 1_000_000,
    prize_award_micro: award,
    prize_award_eva: award / 1_000_000,
    total_due_micro: balance + award,
    total_due_eva: (balance + award) / 1_000_000
  };
}
