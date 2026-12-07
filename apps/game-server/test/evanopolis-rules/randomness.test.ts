import assert from "node:assert/strict";
import test from "node:test";
import { createInitialCardDecks } from "../../src/evanopolis-rules/cards.js";
import { rollDice } from "../../src/evanopolis-rules/dice.js";
import { drawJackpot } from "../../src/evanopolis-rules/jackpot.js";
import { randomIndex } from "../../src/evanopolis-rules/randomness.js";

const ZeroSeed = "00".repeat(32);
const LastBitSeed = "00".repeat(31) + "01";

test("HMAC-SHA256 dice and jackpot match independent vectors", () => {
  assert.deepEqual(rollDice(ZeroSeed, 0), { die_1: 4, die_2: 4, total: 8 });
  assert.deepEqual(rollDice(ZeroSeed, 1), { die_1: 2, die_2: 4, total: 6 });
  assert.deepEqual(rollDice(LastBitSeed, 0), { die_1: 2, die_2: 2, total: 4 });
  assert.deepEqual(rollDice("debug-seed", 0), { die_1: 1, die_2: 2, total: 3 });
  assert.deepEqual(
    Array.from({ length: 6 }, (_, index) => drawJackpot(ZeroSeed, index, 0).segment_index),
    [1, 2, 5, 2, 2, 1]
  );
  assert.deepEqual(drawJackpot(LastBitSeed, 0, 0), { segment_index: 0, won: true });
});

test("both initial deck permutations match independent HMAC-SHA256 vectors", () => {
  assert.deepEqual(createInitialCardDecks(ZeroSeed), [
    {
      deck_id: "luck",
      card_ids: [
        "luck_investor_funding", "luck_halving_market", "luck_documentary_publicity",
        "luck_old_wallet", "luck_heat_sale", "luck_hydroelectric_discount",
        "luck_surplus_energy_sale", "luck_supplier_refund", "luck_market_rally",
        "luck_unexpected_client", "luck_pool_fee_bonus", "luck_efficiency_award",
        "luck_asic_resale", "luck_mining_bonus", "luck_surprise_airdrop",
        "luck_tax_incentive", "luck_funds_recovered"
      ]
    },
    {
      deck_id: "destiny",
      card_ids: [
        "destiny_phishing_scam", "destiny_high_energy_bill", "destiny_urgent_maintenance",
        "destiny_firmware_failure", "destiny_burned_transformer", "destiny_heat_wave",
        "destiny_pool_attack", "destiny_operating_tax", "destiny_import_tariff",
        "destiny_dust_cleanup", "destiny_burned_power_supply", "destiny_asics_customs",
        "destiny_btc_ban", "destiny_inspection_fine", "destiny_rat_network_cable",
        "destiny_noise_insulation", "destiny_bear_market"
      ]
    }
  ]);
});

test("sampling uses the full seed, including seeds that collided in the old 32-bit state", () => {
  const first = "35eb8ee7286b11c995b6c73b9004403f8bb631deb0f8efe62291d9d83ec0868c";
  const second = "d1e4fb61cc74bb890652e53b9fb0f8db95446636bfa9f7d0e3d4e06c3250fd3f";
  assert.equal(randomIndex(ZeroSeed, "dice:1", 0, Number.MAX_SAFE_INTEGER), 4_282_397_482_075_656);
  assert.equal(randomIndex(LastBitSeed, "dice:1", 0, Number.MAX_SAFE_INTEGER), 2_133_499_842_716_479);
  assert.equal(randomIndex(first, "dice:1", 0, Number.MAX_SAFE_INTEGER), 667_941_876_720_511);
  assert.equal(randomIndex(second, "dice:1", 0, Number.MAX_SAFE_INTEGER), 1_292_535_716_224_174);
});
