import type {
  EvanopolisFinalSettlement,
  EvanopolisFinalStanding,
  EvanopolisPlayerState
} from "./evanopolis-state.js";
import { formatEvaMicro } from "./eva-money.js";

export interface FinalSettlementFunds {
  readonly locked_final_prize_fund_micro: number;
  readonly remaining_bank_reserve_micro: number;
  readonly unawarded_jackpot_micro: number;
  readonly referral_balance_micro: number;
  readonly burned_eva_micro: number;
}

export function createFinalSettlement(
  match_id: string,
  players: readonly EvanopolisPlayerState[],
  elimination_order: readonly string[],
  funds: FinalSettlementFunds
): EvanopolisFinalSettlement {
  validateFinalSettlementInputs(players, elimination_order, funds);
  const winner = players.find((player) => player.status === "active");
  if (winner === undefined) {
    throw new Error("Final settlement requires one active winner");
  }
  const ranking_player_ids = [winner.player_id, ...[...elimination_order].reverse()];
  const total_final_prize_fund_micro = funds.locked_final_prize_fund_micro
    + funds.remaining_bank_reserve_micro
    + funds.unawarded_jackpot_micro;
  const awards = prizeAwards(total_final_prize_fund_micro, players.length);
  const standings: EvanopolisFinalStanding[] = ranking_player_ids.map((player_id, index) => {
    const player = players.find((candidate) => candidate.player_id === player_id);
    if (player === undefined) {
      throw new Error(`Final ranking player missing from state: ${player_id}`);
    }
    const prize_award_micro = awards[index] ?? 0;
    const total_due_micro = player.eva_balance_micro + prize_award_micro;
    return {
      rank: index + 1,
      player_id,
      gameplay_balance_micro: player.eva_balance_micro,
      gameplay_balance_eva: Number(formatEvaMicro(player.eva_balance_micro)),
      prize_award_micro,
      prize_award_eva: Number(formatEvaMicro(prize_award_micro)),
      total_due_micro,
      total_due_eva: Number(formatEvaMicro(total_due_micro))
    };
  });
  return {
    match_id,
    reason: "last_player_standing",
    player_count: players.length,
    locked_final_prize_fund_micro: funds.locked_final_prize_fund_micro,
    remaining_bank_reserve_micro: funds.remaining_bank_reserve_micro,
    unawarded_jackpot_micro: funds.unawarded_jackpot_micro,
    total_final_prize_fund_micro,
    total_final_prize_fund_eva: Number(formatEvaMicro(total_final_prize_fund_micro)),
    referral_balance_micro: funds.referral_balance_micro,
    burned_eva_micro: funds.burned_eva_micro,
    standings
  };
}

export function prizeAwards(total_fund_micro: number, player_count: number): readonly number[] {
  if (!Number.isSafeInteger(total_fund_micro) || total_fund_micro < 0) {
    throw new Error(`Invalid final prize fund: ${total_fund_micro}`);
  }
  if (!Number.isSafeInteger(player_count) || player_count < 2 || player_count > 6) {
    throw new Error(`Invalid final settlement player count: ${player_count}`);
  }
  if (player_count === 2) {
    const second = Math.floor(total_fund_micro * 40 / 100);
    return [total_fund_micro - second, second];
  }
  const third = Math.floor(total_fund_micro * 20 / 100);
  const second = Math.floor(total_fund_micro * 30 / 100);
  return [total_fund_micro - second - third, second, third];
}

function validateFinalSettlementInputs(
  players: readonly EvanopolisPlayerState[],
  elimination_order: readonly string[],
  funds: FinalSettlementFunds
): void {
  if (players.filter((player) => player.status === "active").length !== 1) {
    throw new Error("Final settlement requires exactly one active player");
  }
  const player_ids = new Set(players.map((player) => player.player_id));
  if (player_ids.size !== players.length) {
    throw new Error("Final settlement player ids must be unique");
  }
  const eliminated_ids = new Set(elimination_order);
  if (eliminated_ids.size !== elimination_order.length) {
    throw new Error("Elimination order must not contain duplicate players");
  }
  if (elimination_order.length !== players.length - 1) {
    throw new Error("Elimination order must contain every eliminated player");
  }
  for (const player_id of elimination_order) {
    const player = players.find((candidate) => candidate.player_id === player_id);
    if (player === undefined || player.status !== "game_over") {
      throw new Error(`Invalid eliminated player in final ranking: ${player_id}`);
    }
  }
  for (const [fund_name, amount_micro] of Object.entries(funds)) {
    if (!Number.isSafeInteger(amount_micro) || amount_micro < 0) {
      throw new Error(`Invalid ${fund_name}: ${amount_micro}`);
    }
  }
}
