# Evanopolis V1 Rulebook

Status: **approved V1 implementation baseline**  
Language: English  
Ruleset: `evanopolis_v1`
Rules signoff: **2026-11-30**  
Last editorial review: **2026-12-01**

This manual describes the approved V1 rules in player-facing language. Linked
decision documents provide implementation and acceptance detail. A behavior not
included in this rulebook or its linked decisions is not part of the V1
ruleset.

## 1. Game Overview

Evanopolis is a turn-based economic board game about building Bitcoin mining
operations. Players move around a 36-space board, buy terrain and special
properties, develop mining infrastructure, collect rent, and manage EVA.

The server controls dice, card order, balances, ownership, rent, development,
and turn order. Players choose among the actions offered on their turn.

### Objective

Remain solvent and outlast the other players. The match ends when only one
active player remains, and that player wins. Final positions are determined in
reverse bankruptcy order: the last eliminated player finishes second, the
previous eliminated player finishes third, and so on. Up to the top three
positions receive shares of the final prize pool.

The approved
[V1 final ranking and prize settlement rule](v1-final-ranking-and-prize-settlement.md)
divides the final prize fund `50% / 30% / 20%` in matches with three or more
players. Two-player matches use `60% / 40%`. Allocation uses exact integer
micro-EVA and produces one durable, idempotent settlement.

## 2. Game Concepts and Components

- **EVA:** the unit used for balances, purchases, development, cards, and rent.
- **Player pawn:** shows a player's position on the board.
- **Terrain:** a purchasable mining site belonging to one of six cities.
- **Development:** one hydro container followed by up to four machine lots.
- **Machine lot:** 50 mining machines. Four lots represent 200 machines.
- **Special property:** a purchasable property that changes rent or equipment
  commissions.
- **Luck and Destiny:** separate rotating decks of positive and negative
  economic events.
- **Operational bank reserve:** finite match liquidity used for card rewards,
  Start rewards, and bank-funded emergency asset buybacks.
- **Final prize pool:** a locked ledger funded by 50% of bank purchases during
  play. At game end, it also receives the remaining operational reserve and
  any unawarded jackpot. It is shared `50% / 30% / 20%` by the Top 3 or
  `60% / 40%` in a two-player match.
- **Jackpot:** a progressive match-funded pool with one automatic `1/6` draw
  when a player passes or lands on Start.

## 3. Setup

1. Create a room for two to six players with its buy-in.
2. Each admitted account occupies one seat. One wallet may occupy only one seat
   in the same room.
3. Player-facing rooms use one of three ticket tiers: Cheap (`0.1 EVA`),
   Average (`0.5 EVA`), or Deluxe (`1 EVA`), or a custom ticket the host sets
   from `0.01` to `1000 EVA` with up to 2 decimals. Every ticket splits the
   same way, so a custom room plays like a preset one at its own scale. Free
   play uses the Average economy profile without charging a ticket.
4. For each paid seat, the deployed payment contract assigns `2%` of the ticket
   to its on-chain affiliate program. Only the verified `98%` net amount enters
   the closed match economy. For that seat, the net amount is allocated as
   `80%` spendable player balance, `10%` initial jackpot contribution, and
   `10%` initial bank-reserve contribution.
5. All terrain, special properties, containers, and machine lots begin under
   bank control.
6. All pawns begin at Start.
7. The server establishes the player order, dice sequence, and initial order of
   both card decks.

The following table shows what one admitted player contributes to the match.
The player balance belongs to that player. Jackpot and bank-reserve
contributions are added to the shared match balances, so their opening totals
depend on the number of players.

| Room profile | Ticket paid | On-chain affiliate | Player starting balance | Jackpot contribution | Bank-reserve contribution |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cheap | 0.1 EVA | 0.002 EVA | 0.0784 EVA | 0.0098 EVA | 0.0098 EVA |
| Average | 0.5 EVA | 0.01 EVA | 0.392 EVA | 0.049 EVA | 0.049 EVA |
| Deluxe | 1 EVA | 0.02 EVA | 0.784 EVA | 0.098 EVA | 0.098 EVA |
| Free play | No payment | None | 0.4 EVA | 0.05 EVA | 0.05 EVA |

Free play mirrors the nominal Average profile for testing, but it does not move
tokens or create an on-chain affiliate credit. Custom paid tickets use the same
percentages at their selected ticket value.

The original game design expresses prices and rewards in a reference economy
where each player starts with `50 EVA`. V1 preserves those proportions while
scaling the actual amounts to the room's player starting balance:

`actual room amount = reference value × player starting balance ÷ 50`

For example, an Average paid room gives each player `0.392 EVA`; a terrain with
a reference price of `1 EVA` therefore costs `0.00784 EVA` in that room. The
tables below use these reference values so the underlying relationships remain
easy to compare. The game UI always displays the actual scaled amount.

The server stores all authoritative gameplay money as integer micro-EVA, where
`1 EVA = 1,000,000 micro-EVA`. See the source values in the
[original rules draft](../spec/raw_game_rules_spec_draft.txt) and the normative
[buy-in scaling rule](buy-in-scaling-proposal.md).

The approved [buy-in scaling rule](buy-in-scaling-proposal.md) and
[V1 economy, admission, and scope signoff](v1-economy-admission-and-scope-signoff.md)
define the implemented admission referral and net-pool `80%` player / `10%`
jackpot / `10%` bank allocation,
fixed-point gameplay scaling, finite-bank rewards, and bank-payment
distribution. Paid entry uses blockchain ticket payment with server-verified
wallet admission.

## 4. The Board

The board has 36 spaces in clockwise order: 24 terrain spaces, six special
properties, Start, two Luck spaces, two Destiny spaces, and Jail. Prices below
use the `50 EVA` reference economy described in section 3.

| Index | Space | Type | Reference price |
| ---: | --- | --- | ---: |
| 0 | Start | Start | — |
| 1–2 | Caracas terrain 1–2 | Terrain | 1 EVA each |
| 3 | Importer 1 | Special property | 5 EVA |
| 4–5 | Caracas terrain 3–4 | Terrain | 1 EVA each |
| 6 | Luck | Card | — |
| 7–8 | Asuncion terrain 1–2 | Terrain | 2 EVA each |
| 9 | Substation 1 | Special property | 6 EVA |
| 10–11 | Asuncion terrain 3–4 | Terrain | 2 EVA each |
| 12 | Destiny | Card | — |
| 13–14 | Ciudad del Este terrain 1–2 | Terrain | 2 EVA each |
| 15 | Private Workshop | Special property | 8 EVA |
| 16–17 | Ciudad del Este terrain 3–4 | Terrain | 2 EVA each |
| 18 | Jail | Jail | — |
| 19–20 | Minsk terrain 1–2 | Terrain | 3 EVA each |
| 21 | Importer 2 | Special property | 5 EVA |
| 22–23 | Minsk terrain 3–4 | Terrain | 3 EVA each |
| 24 | Luck | Card | — |
| 25–26 | Siberia terrain 1–2 | Terrain | 3 EVA each |
| 27 | Substation 2 | Special property | 6 EVA |
| 28–29 | Siberia terrain 3–4 | Terrain | 3 EVA each |
| 30 | Destiny | Card | — |
| 31–32 | Texas terrain 1–2 | Terrain | 4 EVA each |
| 33 | Cooling Plant | Special property | 10 EVA |
| 34–35 | Texas terrain 3–4 | Terrain | 4 EVA each |

## 5. Turn Sequence

At the beginning of a normal turn, any development ordered by that player is
delivered first. The player then completes these steps:

1. Roll two dice.
2. Move clockwise by the total rolled.
3. Receive the Start reward if the move passes or lands on Start.
4. Resolve the space where the pawn lands.
5. Complete every mandatory action, such as paying rent or resolving a card.
6. Optionally buy an available terrain or special property on that space.
7. End the turn. The next active player then begins.

Development is a between-turn portfolio action. While another player is
active, a player may place at most two pending development orders. When two or
more owned terrain spaces can still be developed, only one pending order may
target each terrain. If exactly one owned terrain remains below level 5, both
orders may target it. Orders are paid immediately and delivered at the
beginning of the ordering player's next turn. Development cannot be ordered
during any phase of that player's own turn. A terrain therefore gains at most
one level per round normally, or two levels when it is the player's only
developable terrain.

> **Approved V1 rule — 90-second turn timer**
>
> Every turn has one server-authoritative 90-second deadline, whether the active
> player is connected or offline. Actions and reconnects do not restart or pause
> it. All players see the same countdown, with warning colors during the final
> 20 seconds. When it expires before the player rolls, the server rolls and
> resolves the landing normally. Optional purchases are declined, mandatory rent
> and cards use the normal liquidation or bankruptcy rules, and a jailed player
> serves the required sentence. The next active player's fresh 90-second turn
> then begins. V1 applies no separate timeout fine: movement and its consequences
> prevent inactivity from becoming a safe strategy.

## 6. Resolving Board Spaces

### Unowned terrain

If the active player can afford the terrain, they may buy it for its printed
price or pass. Buying transfers the terrain to that player immediately.

### Your own terrain

No rent is due. The turn may end after the landing resolves.

### Another player's terrain

The active player must pay the displayed rent to the owner. The owner receives
100% of the rent. The turn cannot end until the rent or resulting game-over
action is resolved.

### Unowned special property

If the active player can afford it, they may buy it for its printed price or
pass. Its effect begins immediately under the current V1 implementation.

### Owned special property

No landing payment is due. Special properties affect the economy through their
described passive effects.

### Luck or Destiny

Draw the next card from the matching deck, acknowledge it, and apply its EVA
change. The resolved card moves to the bottom of its deck.

### Jail

The player is marked as jailed. See section 11.

### Start

Apply the Start reward described in section 12.

## 7. Terrain Development

Each terrain has six states. Costs below use the `50 EVA` reference economy
described in section 3:

| Level | Infrastructure | Machine count | Reference order cost | Base rent rate |
| ---: | --- | ---: | ---: | ---: |
| 0 | Empty terrain | 0 | — | 50% |
| 1 | Hydro container | 0 | 2 EVA | 60% |
| 2 | Container + 1 machine lot | 50 | 1 EVA | 70% |
| 3 | Container + 2 machine lots | 100 | 1 EVA | 80% |
| 4 | Container + 3 machine lots | 150 | 1 EVA | 90% |
| 5 | Container + 4 machine lots | 200 | 1 EVA | 100% |

Development rules:

- A player may develop only terrain they own.
- Development proceeds one level per order. The container must come first;
  machine lots follow in order.
- The order is paid for immediately.
- It is delivered automatically at the beginning of that player's next turn.
- Multiple valid orders may arrive together at that turn start.
- If the player no longer owns the terrain at delivery, the order is cancelled
  and its price is refunded.
- Importer ownership does not gate development purchases in V1.

## 8. Rent

For each terrain:

`invested value = terrain price + delivered container cost + delivered machine-lot costs`

`base rent = invested value × the current level's base rent rate`

Examples before bonuses in the `50 EVA` reference economy:

- Fully developed Caracas: `(1 + 2 + 4) × 100% = 7 reference EVA`.
- Fully developed Texas: `(4 + 2 + 4) × 100% = 10 reference EVA`.

Rent is calculated in exact integer micro-EVA. The UI displays up to six
decimal places as needed and hides unnecessary trailing zeroes. Ordered
infrastructure does not affect rent until it is delivered.

### Complete city bonus

If one player owns all four terrain spaces in a city and all four are level 5,
the rent of those terrain spaces is doubled. Owning all four without fully
developing them gives no rent bonus.

### Special-property rent bonus

Some special properties increase the rent of every terrain their owner holds.
Their percentage bonuses are added together. If a terrain also qualifies for
the complete-city bonus, its rent is doubled after the special-property bonus
is applied. Section 9 lists the effect of each special property.

## 9. Special Properties

The client accepted the V1 model in which these effects are global to the
owner's holdings rather than tied to the special property's board location.

| Property | Reference price | V1 effect |
| --- | ---: | --- |
| Importer 1 | 5 EVA | Its owner receives 10% of every equipment purchase. |
| Importer 2 | 5 EVA | Its owner receives 10% of every equipment purchase. |
| Both Importers | — | If one player owns both, that player receives 20% total rather than two separate 10% payments. |
| Substation 1 | 6 EVA | Terrain owned by its owner receives +10% rent. |
| Substation 2 | 6 EVA | Terrain owned by its owner receives +10% rent. |
| Both Substations | — | If one player owns both, that player's total substation rent bonus becomes +30%. |
| Private Workshop | 8 EVA | Terrain owned by its owner receives +10% rent. |
| Cooling Plant | 10 EVA | Terrain owned by its owner receives +10% rent. |

Equipment commission is credited when a development order is paid.
Importer commission is a player-to-player payment deducted before the
remaining development price enters the bank distribution. The gameplay
referral share of that remaining bank payment is recorded in the immutable
match settlement.

## 10. Luck and Destiny Cards

Luck contains 17 positive events and Destiny contains 17 negative events.

- Each deck is separate and its order is determined by the match seed.
- A drawn card moves to the bottom of its deck, so decks rotate.
- Cards resolve immediately after the player acknowledges the card panel.
- All current effects add or subtract EVA.
- The card values from 1 to 3 reference EVA scale with the room economy
  profile described in section 3.
- Cards are never held in a player's hand.
- Positive cards pay the lesser of their nominal value and the available bank
  reserve. A reward may therefore be paid in full, partially, or as zero, and
  the reserve never becomes negative.
- Negative cards require full payment. Their payments follow the bank
  distribution in section 13.
- If a player cannot pay a negative card from their current balance, automatic
  liquidation runs before insolvency can eliminate the player.
- When the turn deadline expires, an affordable card resolves automatically;
  a negative card that requires liquidation or bankruptcy follows the same
  server-authoritative resolution.

Settlement of an eliminated player's assets is part of the bankruptcy rule in
section 14 rather than the card rule.

See the [card acceptance record](../delivery/2026-11-30-card-acceptance.md) for
the implementation evidence behind these rules.

## 11. Jail

1. Landing on Jail marks the player as jailed.
2. The landing turn ends normally after Jail is resolved.
3. On that player's next turn, they cannot roll.
4. They serve the sentence, are released, and the turn advances.
5. On their following turn, they can roll normally again.

The authoritative turn deadline continues to run during both Jail steps. If it
expires on the landing turn, the server accepts the Jail state and advances the
turn. If it expires on the sentence turn, the server serves the sentence,
releases the player, and advances the turn. Disconnecting or reconnecting does
not remove or restart the sentence.

See the [Jail acceptance record](../delivery/2026-11-30-jail-acceptance.md) for
the implementation evidence behind these rules.

## 12. Start and Jackpot

Passing Start awards 2 reference EVA. Landing exactly on Start awards 3
reference EVA total. These values scale with the room economy profile described
in section 3 and are paid from the finite bank reserve. If the reserve is
insufficient, the player receives the remaining reserve; if it is empty, the
EVA payout is zero.

Each pass or exact landing also triggers one jackpot draw when the jackpot has
a positive balance. Exact landing does not grant a second draw.

The approved [V1 jackpot rule](jackpot-v1-decision.md) uses a six-segment
roulette with one winning segment. A win transfers the complete current jackpot
to the active player's spendable balance; a loss preserves it. Later
contributions reopen the pool after a win, and an unawarded balance at game end
is added to the final prize fund.

The server selects and records the result. The triggering player sees a
six-segment roulette animation; other players are interrupted only when the
draw produces a winner. The animation presents the authoritative result and
does not calculate or change it.

## 13. Money Flows and Bank Ledgers

Whenever a player buys terrain, a special property, or development from the
bank, the bank-directed payment is distributed as follows:

- 30% to referrals.
- 10% to burn.
- 10% to the jackpot.
- 50% to the locked final prize fund.

Terrain and special-property purchases use the split. Development pays any
Importer commission first, and only the remainder uses the split. Negative
cards are charges rather than purchases and therefore do not use it: 100% of a
successful negative-card payment enters the operational bank reserve. Rent is
a direct player-to-player transfer and does not use either rule.

Each referral, burn, and jackpot share is rounded down to integer micro-EVA.
The final prize fund receives the indivisible remainder, so the complete
payment is conserved. Referral and burn remain outside playable balances. The
settlement record identifies their exact allocations; an external payout
system chooses the configured destinations and performs those transfers.

The final prize fund is locked and cannot fund gameplay. The operational
reserve funds positive cards, Start rewards, and emergency asset buybacks. Its
complete remainder joins the final prize fund at game end. See the approved
[economy and scope signoff](v1-economy-admission-and-scope-signoff.md).
The exact separation between gameplay liquidity and locked prizes is defined by
the approved
[operational reserve and final prize fund rule](v1-operational-reserve-and-final-prize-fund.md).

## 14. Bankruptcy and Elimination

### Automatic emergency liquidation

When a player cannot pay a mandatory obligation from their current balance, the
server first determines whether the balance plus bank-funded liquidation of
eligible assets can pay it in full. Nominal asset value beyond the current bank
reserve is unavailable.

If the player is solvent after liquidation, the server automatically raises
only as much EVA as the deterministic liquidation order requires:

1. Cancel paid development orders that have not been delivered, using their
   full recorded price as nominal refund value.
2. Remove delivered machine lots one level at a time for 50% of their price.
3. Remove containers with no remaining machine lots for 50% of their price.
4. Return undeveloped terrain to the bank for 50% of its price, cheapest first.
5. Return special properties to the bank for 50% of their price, cheapest
   first.

Dependencies are always removed in reverse order: a container cannot be
liquidated before its machine lots, and a terrain cannot be liquidated before
its development and pending orders. Board order resolves equal-value ties. The
server stops immediately when the full payment becomes affordable. Every EVA
credited to the player is debited from the finite bank reserve. It pays the
obligation normally; nominal value from the final asset beyond the remaining
shortfall is forfeited rather than credited to either side. If the bank cannot
fund sufficient buybacks, no asset is partially liquidated and bankruptcy
resolution begins. After a successful liquidation, the player remains active
with `0 EVA` and all assets that were not liquidated.

V1 has no player-selected mortgages, loans, persistent debt, or voluntary asset
sales. Liquidation requires no player choice and resolves identically when a
turn expires.

### Insolvency and asset transfer

If the player's balance plus all eligible liquidation value is still
insufficient, the server does not liquidate any assets before game over.

For rent or another obligation owed to a player, the remaining balance,
terrain, delivered development, special properties, and pending development
orders transfer to that creditor. Delivered development keeps its level and
pending orders keep their sequence. The unpaid amount is recorded as the cause
of elimination but is not separately or partially charged after the transfer.

For a negative card or another obligation owed to the bank, the remaining EVA
returns to the bank settlement, terrain and special properties return to the
bank and become purchasable, delivered development is removed, and pending
orders are cancelled without refund.

The eliminated player is skipped in all future turns and play advances to the
next active player. The full authoritative rule and implementation acceptance
cases are recorded in the
[V1 insolvency and automatic asset liquidation plan](v1-insolvency-and-asset-liquidation.md).

The server performs the solvency preflight and deterministic liquidation before
deciding whether a mandatory rent or negative card causes game over.

## 15. Game End

The match ends immediately when a bankruptcy leaves only one active player.
That player finishes first and is declared the winner. No more gameplay actions
are available. Before the final `game_ended` event, any unawarded jackpot
balance is transferred in full to the final prize fund and the jackpot ledger
becomes zero.

The ranking is assigned in reverse bankruptcy order. In a four-player match:

1. The first eliminated player finishes fourth.
2. The second eliminated player finishes third.
3. The last eliminated player finishes second.
4. The remaining active player finishes first.

The locked final prize fund and complete remaining operational reserve combine
into the settlement fund. Matches with
three or more players award `50% / 30% / 20%` to first, second, and third.
Two-player matches award `60% / 40%`. First place receives any indivisible
micro-EVA remainder, so the complete fund is always allocated and the bank
retains nothing. See the approved settlement rule in section 1 for persistence,
presentation, and idempotency requirements.

## 16. Settlement and Operational Boundary

The game server finalizes and persists the authoritative match result,
standings, player amounts due, referral allocation, burn allocation, and audit
evidence. For paid matches, a separate external system consumes that immutable
record and performs the on-chain transfers. Blockchain transfer execution,
retry, confirmation, and custody are outside the game rules.

An active match is not recoverable after a game-server restart. Reconnection is
supported while the authoritative match still exists on the running server.
This operational constraint does not alter ranking or settlement for matches
that have already finished.

## 17. Scope Boundary

This rulebook and its linked decisions define the complete Evanopolis V1
ruleset. Old drafts, exploratory notes, unused options, and behavior not stated
in these sources do not add requirements or rules to V1. Changing gameplay
requires an explicit revision rather than an implicit interpretation of an
older document.

Implementation and acceptance status are tracked separately in the
[V1 delivery dashboard](../delivery/v1-delivery-dashboard.md).
