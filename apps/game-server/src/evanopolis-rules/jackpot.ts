/*
 * Deterministic Evanopolis V1 jackpot drawing.
 * The server selects one of the six seat colors from a domain-separated stream.
 */

import { randomIndex } from "./randomness.js";

export interface JackpotDraw {
  readonly segment_index: number;
  readonly won: boolean;
}

export function drawJackpot(
  random_seed: string,
  jackpot_draw_count: number,
  player_index: number
): JackpotDraw {
  if (!Number.isSafeInteger(player_index) || player_index < 0 || player_index >= 6) {
    throw new Error(`Invalid jackpot player index: ${player_index}`);
  }
  const segment_index = randomIndex(random_seed, "jackpot", jackpot_draw_count, 6);
  return {
    segment_index,
    won: segment_index === player_index
  };
}

