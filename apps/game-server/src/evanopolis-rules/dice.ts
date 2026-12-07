/*
 * Deterministic dice rolling for Evanopolis V1.
 * Keeps seeded dice behavior isolated from command handling and snapshots.
 */

import type { EvanopolisDiceState } from "./evanopolis-state.js";
import { randomIndex } from "./randomness.js";

export function rollDice(random_seed: string, dice_roll_count: number): EvanopolisDiceState {
  const die_1 = randomIndex(random_seed, "dice:1", dice_roll_count, 6) + 1;
  const die_2 = randomIndex(random_seed, "dice:2", dice_roll_count, 6) + 1;
  return {
    die_1,
    die_2,
    total: die_1 + die_2
  };
}
