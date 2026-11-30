/*
 * Deterministic Evanopolis V1 jackpot drawing.
 * The server selects one of the six seat colors from a domain-separated stream.
 */

import { seededRandom } from "./rule-utils.js";

export interface JackpotDraw {
  readonly segment_index: number;
  readonly won: boolean;
}

export function drawJackpot(
  random_seed: string,
  jackpot_draw_count: number,
  player_index: number
): JackpotDraw {
  if (!Number.isSafeInteger(jackpot_draw_count) || jackpot_draw_count < 0) {
    throw new Error(`Invalid jackpot draw count: ${jackpot_draw_count}`);
  }
  if (!Number.isSafeInteger(player_index) || player_index < 0 || player_index >= 6) {
    throw new Error(`Invalid jackpot player index: ${player_index}`);
  }
  const segment_index = Math.floor(
    seededRandom(`${random_seed}:jackpot:${jackpot_draw_count}`)() * 6
  );
  return {
    segment_index,
    won: segment_index === player_index
  };
}

