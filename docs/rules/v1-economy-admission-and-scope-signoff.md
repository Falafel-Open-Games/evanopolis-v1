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

| Tier | Ticket | Starting balance | Initial jackpot | Initial bank reserve |
| --- | ---: | ---: | ---: | ---: |
| Cheap | 0.1 EVA | 0.08 EVA | 0.01 EVA | 0.01 EVA |
| Average | 0.5 EVA | 0.4 EVA | 0.05 EVA | 0.05 EVA |
| Deluxe | 1 EVA | 0.8 EVA | 0.1 EVA | 0.1 EVA |

Every admitted seat contributes its ticket exactly once. The ticket is split
`80%` to the player's spendable starting balance, `10%` to the initial jackpot,
and `10%` to the initial finite bank reserve.

The room host may instead choose a custom ticket from `0.01` through `1000 EVA`
with at most two decimal places. A custom ticket uses the same `80 / 10 / 10`
allocation and scales the complete gameplay economy from its resulting player
starting balance.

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

## 3. Bank-Directed Payment Split

Every successful gameplay payment whose recipient is the bank is divided
exactly once:

- `30%` to the referral-program ledger;
- `10%` to the burn ledger;
- `10%` to the progressive jackpot; and
- `50%` to the finite bank reserve.

This applies to terrain and special-property purchases, the bank-directed
portion of development orders, successful negative-card payments, and any V1
rule that explicitly names the bank as recipient. Rent and bankruptcy transfers
owed to another player are direct player-to-player transfers and are not split.

The split uses deterministic integer micro-EVA allocation:

1. `referral = floor(gross × 30 / 100)`
2. `burn = floor(gross × 10 / 100)`
3. `jackpot = floor(gross × 10 / 100)`
4. `bank reserve = gross - referral - burn - jackpot`

The bank reserve therefore receives any indivisible atomic remainder. The four
shares always sum to the exact gross payment, so V1 never creates or discards
EVA. For example, a `144 micro-EVA` bank payment becomes `43` referral, `14`
burn, `14` jackpot, and `73` bank reserve.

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

V1 does not implement a player referral graph inside Evanopolis.

The complete referral ledger for a paid match is assigned to one deployment
configuration value: the client-controlled referral-program treasury wallet.
The wallet may distribute those funds under the client's external referral
program, but that later distribution is not gameplay state and cannot change a
finished match.

The complete burn ledger is assigned to one configured burn address on the
required chain. The burn address must be different from every operational,
referral, prize, and player wallet.

Both ledgers:

- remain outside playable balances throughout the match;
- cannot fund cards, Start rewards, jackpot, liquidation, or final prizes;
- settle only after the authoritative match settlement is final;
- produce durable settlement instructions tied to the match id;
- execute at most once, with retry-safe transaction tracking; and
- remain ledger-only in free play.

A paid production deployment is not settlement-ready unless both destination
addresses are configured and validated. The game server records authoritative
amounts; the external settlement boundary performs blockchain transfers from
those stored instructions and never recalculates gameplay.

## 6. Bank Reserve and Final Settlement

The bank reserve is temporary match liquidity rather than bank revenue. During
play it funds positive cards and Start rewards under the approved finite-bank
rule. At game end its complete remainder becomes the final prize fund and is
settled under the approved ranking and prize rule. The reserve then becomes
zero.

Jackpot, referral, and burn balances are separate ledgers and never become part
of the final prize fund.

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
3. Preserve the exact `80 / 10 / 10` ticket allocation.
4. Apply deterministic floor-and-remainder allocation to every bank payment.
5. Preserve Importer-first commission ordering.
6. Add validated referral-treasury and burn-address configuration.
7. Export both match ledgers as durable, idempotent settlement instructions.
8. Remove prepaid-credit language from the V1 production contract and
   acceptance materials.

## 9. Acceptance Criteria

The decision is implemented when:

- every preset and representative custom tickets produce the exact ticket
  allocation and scaled values;
- paid admission rejects a ticket that differs from trusted room metadata;
- representative purchases, development, rent, cards, rewards, liquidation,
  and reconnects work in all three presets;
- custom tickets at the minimum, maximum, and representative intermediate
  values support property, development, Importer commission, and bank split;
- every bank payment conserves its gross amount across the four ledgers;
- indivisible bank-split remainders go only to the bank reserve;
- Importer commission is paid before and excluded from the bank split;
- referral and burn instructions use the configured destinations and exact
  stored match amounts;
- retrying settlement cannot transfer either ledger twice;
- free play moves no external funds; and
- the delivery scope contains no unresolved admission or economy decision.

