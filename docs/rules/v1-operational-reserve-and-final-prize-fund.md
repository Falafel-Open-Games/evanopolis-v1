# V1 Operational Reserve and Final Prize Fund

Status: **approved for V1 and implemented in the authoritative game ledger**

## Decision

Evanopolis V1 keeps two independent bank-side gameplay ledgers:

- the **operational bank reserve**, which is finite spendable liquidity during
  the match; and
- the **final prize fund**, which is locked during play and can be used only by
  final ranking settlement.

They must never be represented as one shared balance. In particular, purchases
cannot replenish the liquidity used to buy assets back during emergency
liquidation, and gameplay payouts cannot consume money already assigned to the
final prizes.

## Admission Funding

Each admitted ticket is allocated exactly once:

- 80% to the player's spendable starting balance;
- 10% to the initial jackpot; and
- 10% to the initial operational bank reserve.

The final prize fund begins at zero. It is funded by gameplay purchases.

## Purchase Waterfall

A purchase means payment for terrain, a special property, or development sold
by the bank. Each purchase amount that remains after any Importer commission is
split exactly once:

- 30% referral;
- 10% burn;
- 10% jackpot; and
- 50% final prize fund.

Referral, burn, and jackpot round down independently in integer micro-EVA. The
final prize fund receives the indivisible remainder:

`final_prize = gross - referral - burn - jackpot`

This interpretation follows the raw specification's wording, which applies the
waterfall to purchases made from the bank. The 50% destination is final prizes,
not operating liquidity.

## Operating Flows

Card effects are not purchases:

- a negative card transfers 100% of the amount paid into the operational bank
  reserve;
- a positive card pays from the operational reserve;
- a Start reward pays from the operational reserve.

A positive card or Start reward pays the lesser of its nominal value and the
available operational reserve. The reserve never becomes negative and the
server never creates EVA to complete a payout.

Emergency liquidation is also an operating flow. The bank can buy back pending
orders, development, terrain, and special properties only with its current
operational reserve. The locked final prize fund is unavailable. If the reserve
cannot finance enough eligible buybacks to cover the complete obligation, the
preflight reports insolvency and bankruptcy follows without a partial
liquidation.

Rent and player-creditor bankruptcy transfers remain player-to-player and touch
neither bank ledger.

## Final Settlement

After the final gameplay obligation and bankruptcy transition have resolved:

`settlement_fund = final_prize_fund + remaining_operational_reserve`

The server atomically captures the combined amount, zeros both source ledgers,
and applies the approved ranking distribution. Before that allocation, any
unawarded jackpot balance is added to the final prize fund. Referral and burn
remain separate.

## Conservation and Audit Contract

The authoritative snapshot exposes both `bank_reserve_micro` and
`final_prize_fund_micro`. Purchase events expose the exact four-way allocation;
negative-card payments emit an operating-reserve replenishment event. Every
state transition must conserve integer micro-EVA across player balances,
operational reserve, final prize fund, jackpot, referral, and burn ledgers,
until the authoritative settlement record captures the final allocations for
the external payout system.

Persisted beta matches from the previous single-ledger interpretation are not
migrated. V1 has no backwards-compatibility requirement; the server accepts
only the current state format.

## Acceptance Criteria

- A property purchase increases the final prize fund and does not change the
  operational reserve.
- A development purchase applies Importer commission first, then sends the
  purchase remainder through the four-way waterfall.
- A negative card increases only the operational reserve by its complete paid
  amount.
- Positive cards, Start rewards, and liquidation buybacks cannot draw from the
  final prize fund.
- Monetary conservation includes both bank ledgers.
- Final settlement combines both ledgers exactly once and leaves no retained
  bank balance.

