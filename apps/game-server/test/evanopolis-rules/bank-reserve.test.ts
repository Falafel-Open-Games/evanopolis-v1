import assert from "node:assert/strict";
import test from "node:test";
import {
  distributePurchasePayment,
  payRewardFromBank
} from "../../src/evanopolis-rules/bank-reserve.js";

test("purchases split exactly into referrals, burn, jackpot, and final prize fund", () => {
  assert.deepEqual(distributePurchasePayment(40_000), {
    gross_amount_micro: 40_000,
    referral_amount_micro: 12_000,
    burn_amount_micro: 4_000,
    jackpot_amount_micro: 4_000,
    final_prize_fund_amount_micro: 20_000
  });
});

test("purchase distribution assigns indivisible remainders to the final prize fund", () => {
  assert.deepEqual(distributePurchasePayment(144), {
    gross_amount_micro: 144,
    referral_amount_micro: 43,
    burn_amount_micro: 14,
    jackpot_amount_micro: 14,
    final_prize_fund_amount_micro: 73
  });
  assert.deepEqual(distributePurchasePayment(1), {
    gross_amount_micro: 1,
    referral_amount_micro: 0,
    burn_amount_micro: 0,
    jackpot_amount_micro: 0,
    final_prize_fund_amount_micro: 1
  });
});

test("purchase distribution conserves every safe atomic amount", () => {
  for (const gross_amount_micro of [0, 1, 9, 10, 144, Number.MAX_SAFE_INTEGER]) {
    const distribution = distributePurchasePayment(gross_amount_micro);
    assert.equal(
      distribution.referral_amount_micro
        + distribution.burn_amount_micro
        + distribution.jackpot_amount_micro
        + distribution.final_prize_fund_amount_micro,
      gross_amount_micro
    );
  }
});

test("purchase distribution rejects negative or unsafe amounts", () => {
  assert.throws(() => distributePurchasePayment(-1), /Invalid purchase payment/);
  assert.throws(() => distributePurchasePayment(Number.MAX_SAFE_INTEGER + 1), /Invalid purchase payment/);
});

test("finite bank rewards pay fully, partially, or zero without overdrawing", () => {
  assert.deepEqual(payRewardFromBank(20_000, 50_000), {
    actual_amount_micro: 20_000,
    bank_reserve_micro: 30_000
  });
  assert.deepEqual(payRewardFromBank(20_000, 7_000), {
    actual_amount_micro: 7_000,
    bank_reserve_micro: 0
  });
  assert.deepEqual(payRewardFromBank(20_000, 0), {
    actual_amount_micro: 0,
    bank_reserve_micro: 0
  });
});

test("bank reward inputs must be non-negative safe integers", () => {
  assert.throws(() => payRewardFromBank(-1, 0), /Invalid nominal bank reward/);
  assert.throws(() => payRewardFromBank(1, -1), /Invalid bank reserve/);
  assert.throws(() => payRewardFromBank(0.5, 1), /Invalid nominal bank reward/);
});
