# V1 Insolvency and Automatic Asset Liquidation

Status: approved and implemented for V1.

Decision date: 2026-11-30.

This document defines the authoritative Evanopolis V1 response when a player
cannot pay a mandatory obligation from their current EVA balance. It reconciles
the original insufficient-rent rule with the later client direction that a
player must be allowed to use their assets before being eliminated.

The original rule transfers a rent debtor's remaining money and properties to
the terrain owner. The later
[post-demo feedback](../demo/2026-09-14-post-demo-feedback.md#game-over-and-insolvency)
requires mortgage or liquidation before that transfer and distinguishes debt
owed to a player from debt caused by a Destiny card. This decision preserves
both intentions without adding a persistent mortgage system.

## V1 Decision

V1 uses automatic emergency liquidation rather than player-controlled
mortgages, loans, voluntary sales, or persistent debt.

Emergency liquidation is server-authoritative and requires no choice from the
player. It applies equally to an explicit resolution command and to automatic
resolution when the turn deadline expires.

The objective is to pay a mandatory obligation in full while disposing of as
little of the player's portfolio as the deterministic order requires. A player
reaches game over only when their current balance plus the liquidation value of
all eligible assets is still less than the obligation.

## Trigger and Solvency Check

Emergency liquidation begins only when all of the following are true:

1. The player has a mandatory payment pending.
2. The payment must be resolved before the turn can end.
3. The player's current EVA balance is less than the full payment.

Before changing balances or assets, the server calculates:

`buyback capacity = min(total eligible liquidation value, bank reserve)`

`available value = current EVA balance + buyback capacity`

- If available value is at least the obligation, the player is solvent and the
  server performs automatic liquidation.
- If available value is less than the obligation, the player is insolvent. The
  server performs no intermediate liquidation and proceeds directly to the
  bankruptcy transfer appropriate to the creditor.

This preflight rule prevents an inevitably insolvent player from selling assets
to the bank immediately before those assets should transfer to another player.

## Liquidation Values

Assets already delivered to the board return 50% of their scaled purchase
price:

- each delivered machine lot returns 50% of its order price;
- a delivered hydro container returns 50% of its order price;
- an undeveloped terrain returns 50% of its purchase price; and
- a special property returns 50% of its purchase price.

A paid development order that has not yet been delivered has its full recorded
order price as its nominal cancellation value. Like every other liquidation,
the actual refund is limited by the available bank reserve.

All calculations use the match's authoritative micro-EVA integer values. No
floating-point calculation or display rounding participates in solvency.
Liquidation is a bank buyback and is capped by the finite bank reserve. Every
micro-EVA credited to the player is debited from that reserve. It does not
reverse or alter jackpot, referral, burn, or Importer allocations already
recorded when the asset was purchased. If the reserve cannot fund enough
buybacks to cover the obligation, the player is insolvent and the preflight
leaves every asset untouched.

## Deterministic Liquidation Order

The server repeatedly selects the next eligible asset in this order and stops
as soon as the player's balance can pay the obligation in full:

1. Cancel pending development orders, newest level first on each terrain.
2. Remove delivered machine lots, one level at a time.
3. Remove hydro containers from terrains with no remaining machine lots.
4. Return undeveloped terrains to the bank, from the lowest purchase price to
   the highest.
5. Return special properties to the bank, from the lowest purchase price to the
   highest.

An item is eligible only when removing it preserves the development hierarchy:

- the highest pending level on a terrain must be cancelled before an earlier
  pending level;
- the highest delivered machine-lot level must be removed first;
- a container cannot be removed while its terrain has a delivered or pending
  machine lot; and
- a terrain cannot be returned while it has delivered development or a pending
  development order.

Equal-value assets are ordered by their board-space order. Equal-value pending
orders on the same space are ordered by descending target level and then by
their authoritative order identifier. These tie-breakers make the result
reproducible in live play, reconnects, tests, and replays.

The final liquidation may be worth more EVA than the exact shortfall. The
player receives only the amount required to complete the mandatory payment;
the excess nominal liquidation value is forfeited and no EVA moves for that
portion. The server never
liquidates another asset after the balance is sufficient. Because emergency
liquidation begins only when the player's balance is below the obligation, a
successful liquidation and payment leave that player with `0 EVA`.

For example, a player who owes `1 EVA`, holds `0.2 EVA`, and has three machine
lots worth `0.5 EVA` each in liquidation loses two machine lots, provided the
bank has at least `0.8 EVA` available. The first credits `0.5 EVA`; the second
credits the remaining `0.3 EVA` shortfall and forfeits its `0.2 EVA` excess
nominal value. The full obligation is paid, the player finishes with `0 EVA`,
and the third machine lot and other assets stay with the player.

## Successful Resolution

After sufficient assets have been liquidated:

1. The full mandatory amount is paid to its normal recipient.
2. The obligation is cleared.
3. The player remains active with `0 EVA` and all unsold assets.
4. Normal turn resolution continues.

For rent, the terrain owner receives the full rent. For a negative card, the
payment follows the approved bank-payment distribution. Liquidation changes how
the payer raises EVA; it does not change where the underlying payment goes.

## Bankruptcy After Failed Solvency Check

### Debt owed to another player

When rent or another player-owned asset is the cause of insolvency:

- the eliminated player's entire remaining EVA balance transfers to the
  creditor;
- all owned terrain and delivered development transfer to the creditor without
  losing development levels;
- all owned special properties transfer to the creditor;
- pending development orders tied to transferred terrain transfer to the
  creditor and retain their delivery sequence; and
- the unpaid obligation is recorded as the cause of elimination but is not
  additionally or partially charged after the asset transfer.

### Debt owed to the bank

When a negative card or another bank obligation is the cause of insolvency:

- the eliminated player's remaining EVA returns to the bank settlement;
- owned terrain and special properties return to bank ownership and become
  available for purchase again;
- delivered development is removed from returned terrain; and
- pending development orders are cancelled without a refund.

In both cases the player becomes `game_over`, is skipped in future turns, and
play advances to the next active player. If only one active player remains, the
match ends immediately under the existing last-player-standing rule.

## Observable Outcome

Snapshots and events must let every client recover and present:

- which obligation triggered emergency liquidation or bankruptcy;
- each cancelled order or liquidated asset and its credited value;
- the mandatory payment that followed a successful liquidation;
- the eliminated player and creditor after failed solvency; and
- the final ownership, development, balances, active player, and match phase.

The client does not present an asset-selection interface. It shows the resolved
outcome through the normal event log or notification presentation and renders
the authoritative resulting snapshot.

## Implementation Acceptance

The implementation is complete when focused automated tests and one staged
multiplayer validation cover:

- an affordable obligation that performs no liquidation;
- cancellation of pending orders only until payment becomes affordable;
- machine-lot, container, terrain, and special-property liquidation order;
- deterministic tie-breaking between equal-value assets;
- forfeiture of nominal liquidation value beyond the remaining shortfall;
- insolvency without partial liquidation when the bank cannot fund enough
  buybacks;
- conservation of the combined player, bank, jackpot, referral, and burn
  ledgers across liquidation;
- successful rent and negative-card payment after liquidation;
- player-creditor bankruptcy with delivered and pending development transfer;
- bank-creditor bankruptcy with assets returned and development cleared;
- identical results from explicit resolution and turn timeout; and
- game end when bankruptcy leaves one active player.

Implemented on 2026-11-30 with server-authoritative preflight, deterministic
liquidation, player-creditor and bank-creditor bankruptcy settlement, timeout
parity, detailed liquidation events, and one compact client-visible liquidation
summary.

