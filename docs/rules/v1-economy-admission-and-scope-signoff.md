# Evanopolis V1 Economy, Admission, and Scope Signoff

Status: **approved V1 rule**  
Date: **2026-11-30**

This document closes the remaining small rule decisions around ticket scaling,
bank-directed payments, Importer commissions, referral and burn destinations,
paid admission, and the boundary of the V1 product.

It records the implemented baseline where that baseline is complete and narrows
production scope where a broader option would introduce an unsupported or
ambiguous settlement path.

## 1. Paid Tickets and Admission

V1 paid rooms may use one of these ticket presets:

| Tier | Gross ticket | Admission affiliate | Net game pool | Starting balance | Initial jackpot | Initial bank reserve |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cheap | 0.1 EVA | 0.002 EVA | 0.098 EVA | 0.0784 EVA | 0.0098 EVA | 0.0098 EVA |
| Average | 0.5 EVA | 0.01 EVA | 0.49 EVA | 0.392 EVA | 0.049 EVA | 0.049 EVA |
| Deluxe | 1 EVA | 0.02 EVA | 0.98 EVA | 0.784 EVA | 0.098 EVA | 0.098 EVA |

Every admitted seat contributes its ticket exactly once. The deployed contract
credits `2%` to its on-chain affiliate program and transfers the remaining
`98%` to the game payout target. That verified net game pool, never the gross
ticket, is split `80%` to the player's spendable starting balance, `10%` to the
initial jackpot, and `10%` to the initial finite bank reserve.

The room host may instead choose a custom ticket from `0.01` through `1000 EVA`
with at most two decimal places. Its verified post-contract net amount uses the
same `80 / 10 / 10` allocation and scales the complete gameplay economy from
its resulting player starting balance.

Blockchain payment verified against the admitted wallet is the only paid-entry
path in V1. Prepaid account credit, manual admission, and an operator bypass are
not V1 entry methods. Free play remains available for testing without moving
tokens and uses the Average gameplay economy.

Production room metadata is authoritative for both preset and custom ticket
amounts. The wallet must pay that exact amount, and the game server rejects any
client-supplied tier or ticket that differs from the trusted room metadata.

## 2. Gameplay Scaling

The Average tier is the reference gameplay economy. Cheap uses `0.2×` and
Deluxe uses `2×` every monetary value in that reference economy. A custom ticket
uses its exact calculated multiplier rather than being rounded to a preset.

The authoritative general formula remains:

`scaled raw value = raw EVA value × player starting balance / 50`

It applies to:

- terrain and special-property prices;
- containers and machine lots;
- rent and liquidation values;
- Luck and Destiny card amounts;
- Start rewards; and
- every other fixed gameplay EVA amount defined by the V1 rulebook.

Percentages, dice values, machine counts, board positions, jackpot odds, and
other non-monetary quantities do not scale. All monetary state and calculation
uses integer micro-EVA; displayed decimals never participate in a rule.

## 3. Purchase Payment Split

Every successful terrain, special-property, or development purchase from the
bank is divided exactly once:

- `30%` to the referral-program ledger;
- `10%` to the burn ledger;
- `10%` to the progressive jackpot; and
- `50%` to the locked final prize fund.

This applies to terrain and special-property purchases and the bank-directed
portion of development orders. It does not apply merely because the bank is a
recipient. Rent and bankruptcy transfers owed to another player are direct
player-to-player transfers and are not split.

The split uses deterministic integer micro-EVA allocation:

1. `referral = floor(gross × 30 / 100)`
2. `burn = floor(gross × 10 / 100)`
3. `jackpot = floor(gross × 10 / 100)`
4. `final prize fund = gross - referral - burn - jackpot`

The final prize fund therefore receives any indivisible atomic remainder. The four
shares always sum to the exact gross payment, so V1 never creates or discards
EVA. For example, a `144 micro-EVA` bank payment becomes `43` referral, `14`
burn, `14` jackpot, and `73` final prize fund.

Negative cards are operating charges, not purchases. A successful negative-card
payment transfers 100% of its amount to the operational bank reserve. Positive
cards and Start rewards debit only that reserve and pay the lesser of their
nominal value and its available balance. No card flow changes referral, burn,
jackpot, or the locked final prize fund.

## 4. Importer Commission Ordering

Development orders resolve in this order:

1. The buyer pays the complete scaled order price.
2. Each applicable Importer owner receives the approved commission.
3. One Importer pays `10%`; both Importers owned by the same player pay `20%`
   total.
4. The remainder after commission is the bank-directed amount.
5. Only that remainder receives the `30 / 10 / 10 / 50` bank split.

Importer commission is therefore a player-to-player payment. It is not paid by
the bank and is not recursively included in the bank split.

## 5. Referral and Burn Settlement

The production payment contracts implement first-referrer attribution per
wallet and credit the admission-time `2%` affiliate fee on-chain. Evanopolis
records the verified `GamePlayed` gross amount, net amount, and potential
referrer as admission evidence, but it does not recalculate or repay that fee.

This admission affiliate fee is distinct from the referral ledger generated by
bank-directed gameplay purchases.

The complete gameplay referral ledger for a paid match is recorded as the amount owed to
the client's external referral program. The complete burn ledger is recorded as
the amount to burn. Selecting treasury and burn addresses belongs to the
external payout system; those destinations are not gameplay state and cannot
change a finished match.

Both ledgers:

- remain outside playable balances throughout the match;
- cannot fund cards, Start rewards, jackpot, liquidation, or final prizes;
- become final only after the authoritative match settlement is final;
- produce durable audit allocations tied to the match id; and
- remain ledger-only in free play.

The game server records authoritative amounts and exposes them through an
authenticated read-only API. The external consumer owns destination
configuration and performs blockchain transfers from the stored evidence
without recalculating gameplay. Evanopolis does not execute or track those
transfers.

## 6. Operational Reserve and Final Settlement

The operational bank reserve and final prize fund are separate authoritative
ledgers. During play, the reserve funds positive cards, Start rewards, and
emergency asset buybacks. Negative-card charges replenish it. The locked final
prize fund receives the 50% purchase share and cannot be spent during gameplay.

At game end, the complete operational-reserve remainder is transferred into the
final prize fund. The combined fund is settled under the approved ranking and
prize rule, and both gameplay ledgers become zero.

The jackpot, referral, and burn balances are separate ledgers during play. At
game end, any unawarded jackpot joins the final prize fund; referral and burn
remain separate.

The complete ledger boundary and flow classification are normative in
[V1 Operational Reserve and Final Prize Fund](v1-operational-reserve-and-final-prize-fund.md).

## 7. V1 Scope Boundary

The approved V1 product consists of:

- behavior stated as approved in the Evanopolis V1 rulebook and its linked
  decision documents;
- the production blockchain admission flow;
- the authoritative server, supported browser client, and operational package
  required by the delivery checklist; and
- the acceptance cases explicitly named by those documents.

A behavior not included in those sources is not a V1 delivery requirement. It
cannot become required through an old draft, exploratory note, demo question,
or unused development option. Changing this boundary requires an explicit
revision of the approved rulebook rather than an implicit interpretation.

## 8. Implementation Consequences

Closing this signoff requires the implementation to:

1. Preserve Cheap, Average, Deluxe, and the existing custom-ticket range in
   production room creation.
2. Keep free play on the Average economy.
3. Record the verified `2%` admission affiliate allocation and apply the exact
   `80 / 10 / 10` allocation only to the verified net game pool.
4. Apply deterministic floor-and-remainder allocation to every bank purchase.
5. Preserve Importer-first commission ordering.
6. Persist referral and burn allocations in the authoritative settlement record.
7. Export the complete match settlement through an authenticated read-only API.
8. Remove prepaid-credit language from the V1 production contract and
   acceptance materials.

## 9. Acceptance Criteria

The decision is implemented when:

- every preset and representative custom ticket reconciles gross payment,
  admission affiliate allocation, net game pool, and scaled values exactly;
- paid admission rejects a ticket that differs from trusted room metadata;
- representative purchases, development, rent, cards, rewards, liquidation,
  and reconnects work in all three presets;
- custom tickets at the minimum, maximum, and representative intermediate
  values support property, development, Importer commission, and bank split;
- every bank purchase conserves its gross amount across the four destination ledgers;
- indivisible purchase-split remainders go only to the final prize fund;
- negative cards replenish only the operational reserve;
- Importer commission is paid before and excluded from the bank split;
- referral and burn allocations expose the exact stored match amounts;
- repeated API queries return the same immutable settlement evidence;
- free play moves no external funds; and
- the delivery scope contains no unresolved admission or economy decision.

