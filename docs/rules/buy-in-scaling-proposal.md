# V1 Buy-In Scaling and Bank Accounting

Status: **approved V1 rule; implementation gaps identified separately**  
Date: 2026-09-24
Implementation audit: **2026-09-25**  
Rules signoff: **2026-11-30**  

## Approved Decision

The client has approved three room ticket values:

- `0.1 EVA`
- `0.5 EVA`
- `1 EVA`

The V1 rule treats the room ticket as the player's gross contribution. The
deployed payment contract credits `2%` to its affiliate program before the
remaining `98%` enters the match. That verified net game pool is divided into:

- the player's spendable starting balance;
- an initial contribution to the shared jackpot; and
- an initial contribution to the match bank reserve.

The player's starting balance is therefore intentionally lower than the ticket
price.

V1 uses the following allocation of the net game pool:

- `80%` player starting balance;
- `10%` initial jackpot contribution; and
- `10%` initial bank-reserve contribution.

These percentages are approved.

The raw rules define a base economy with a `50 EVA` starting balance and this
scaling formula:

`scaled value = raw 50-EVA value × (net player starting balance / 50 EVA)`

The implementation preserves the raw gameplay proportions while treating the
approved `0.5 EVA` ticket as the normal/default tier. Under the approved
allocation, that paid ticket gives the player a `0.392 EVA` starting
balance. Prices and rewards are scaled from that spendable balance, not from
the full ticket, so their relationship to the player's initial funds remains
equivalent to the raw `50 EVA` economy.

## Implemented Profiles for the Approved Ticket Values

| Room tier | Gross ticket | Affiliate: 2% | Net game pool | Player: 80% net | Jackpot: 10% net | Bank: 10% net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cheap | 0.1 EVA | 0.002 EVA | 0.098 EVA | 0.0784 EVA | 0.0098 EVA | 0.0098 EVA |
| Average / normal | 0.5 EVA | 0.01 EVA | 0.49 EVA | 0.392 EVA | 0.049 EVA | 0.049 EVA |
| Deluxe | 1 EVA | 0.02 EVA | 0.98 EVA | 0.784 EVA | 0.098 EVA | 0.098 EVA |

The amounts in this table are contributed by each player. For a match with
`N` paid seats:

`initial jackpot = verified net game pool × 10% × N`

`initial bank reserve = verified net game pool × 10% × N`

The `0.5 EVA` ticket replaces the raw `50 EVA` room as the player-facing normal
tier. Its `0.392 EVA` paid player allocation becomes the reference starting balance
for scaling terrain, development, rent, and Start rewards.

## Scaling Rule

Every amount that belongs to the playable match economy should be derived from
the room ticket:

`player starting balance = verified net game pool × 80%`

`gameplay scale = player starting balance / 50 EVA`

`scaled gameplay value = raw value × gameplay scale`

The ticket allocation itself is calculated separately. Jackpot and bank seed
amounts must not be credited to the player's spendable balance.

Percentages and non-monetary quantities do not scale. Examples include rent
rates, commission rates, purchase-distribution percentages, dice values,
machine counts, board positions, and jackpot odds.

## Proposed Price Table

### Terrain

| City | Raw value | Cheap: 0.1 EVA | Normal: 0.5 EVA | Deluxe: 1 EVA |
| --- | ---: | ---: | ---: | ---: |
| Caracas | 1 EVA | 0.001568 EVA | 0.00784 EVA | 0.01568 EVA |
| Asuncion | 2 EVA | 0.003136 EVA | 0.01568 EVA | 0.03136 EVA |
| Ciudad del Este | 2 EVA | 0.003136 EVA | 0.01568 EVA | 0.03136 EVA |
| Minsk | 3 EVA | 0.004704 EVA | 0.02352 EVA | 0.04704 EVA |
| Siberia | 3 EVA | 0.004704 EVA | 0.02352 EVA | 0.04704 EVA |
| Texas | 4 EVA | 0.006272 EVA | 0.03136 EVA | 0.06272 EVA |

### Development

| Purchase | Raw value | Cheap: 0.1 EVA | Normal: 0.5 EVA | Deluxe: 1 EVA |
| --- | ---: | ---: | ---: | ---: |
| Hydro container | 2 EVA | 0.003136 EVA | 0.01568 EVA | 0.03136 EVA |
| One machine lot | 1 EVA | 0.001568 EVA | 0.00784 EVA | 0.01568 EVA |

Machine quantities remain unchanged: each lot still represents 50 machines,
and a terrain still supports four lots.

### Special Properties

| Property | Raw value | Cheap: 0.1 EVA | Normal: 0.5 EVA | Deluxe: 1 EVA |
| --- | ---: | ---: | ---: | ---: |
| Importer 1 | 5 EVA | 0.00784 EVA | 0.0392 EVA | 0.0784 EVA |
| Substation 1 | 6 EVA | 0.009408 EVA | 0.04704 EVA | 0.09408 EVA |
| Private Workshop | 8 EVA | 0.012544 EVA | 0.06272 EVA | 0.12544 EVA |
| Importer 2 | 5 EVA | 0.00784 EVA | 0.0392 EVA | 0.0784 EVA |
| Substation 2 | 6 EVA | 0.009408 EVA | 0.04704 EVA | 0.09408 EVA |
| Cooling Plant | 10 EVA | 0.01568 EVA | 0.0784 EVA | 0.1568 EVA |

### Start Rewards

| Event | Raw value | Cheap: 0.1 EVA | Normal: 0.5 EVA | Deluxe: 1 EVA |
| --- | ---: | ---: | ---: | ---: |
| Pass Start | 2 EVA | 0.003136 EVA | 0.01568 EVA | 0.03136 EVA |
| Land exactly on Start | 3 EVA total | 0.004704 EVA total | 0.02352 EVA total | 0.04704 EVA total |

The free jackpot draw earned by passing or landing on Start is a count, not an
EVA amount, so it does not scale.

## Recurring Jackpot Rounds

The jackpot may be awarded more than once during a match. Each award closes
one jackpot round and later contributions can open a new round.

- Passing or landing exactly on Start triggers a jackpot raffle while the
  current jackpot round is open and funded.
- A losing raffle leaves the jackpot open for later eligible Start events.
- The first winning raffle transfers the entire current jackpot balance to the
  winner's spendable player balance and closes the current jackpot round.
- The jackpot balance becomes zero immediately after that transfer.
- Eligible later contributions accumulate toward a new jackpot round. The
  jackpot reopens immediately when its balance becomes positive. There is no
  minimum funding threshold beyond the smallest supported positive atomic-unit
  balance.
- Passing or landing on Start does not trigger a raffle while the jackpot
  balance is zero.
- Closing the jackpot does not change the separate Start EVA reward. That
  reward continues to follow the finite-bank exhaustion rule.
- Jackpot EVA is not removed from the match after it is awarded. Once credited
  to the winner, it behaves like any other player balance: it may be spent on
  purchases, paid to another player, or transferred under the approved
  bankruptcy rules.
- The authoritative match snapshot and gameplay event history must identify
  whether the jackpot is open or closed and, once won, identify the winner and
  awarded amount.

The client requested a visible jackpot animation on every eligible Start
crossing. The animation therefore runs for each funded raffle, including losing
raffles. It does not run while the jackpot balance is zero.

## Rent

Rent continues to use the raw percentage rules:

`invested value = scaled terrain price + scaled delivered development cost`

`base rent = invested value × level rent rate`

The level rates remain `50%`, `60%`, `70%`, `80%`, `90%`, and `100%`.
Complete-city and special-property multipliers also remain unchanged.

Example for an empty Caracas terrain:

| Tier | Terrain price | Level-0 rate | Rent |
| --- | ---: | ---: | ---: |
| Cheap | 0.001568 EVA | 50% | 0.000784 EVA |
| Normal | 0.00784 EVA | 50% | 0.00392 EVA |
| Deluxe | 0.01568 EVA | 50% | 0.00784 EVA |

## Other Monetary Values

The same multiplier should apply to monetary values added later, including:

- approved Luck and Destiny card amounts;
- fixed jackpot payouts, if the approved jackpot uses fixed amounts;
- fixed bank-reserve targets, if any;
- any fixed minimum or maximum mortgage values;
- fixed prize amounts, if prizes are not defined solely as percentages of a
  funded pool.

Amounts already defined as a percentage of a transaction or funded pool do not
need a second scaling step. Examples include Importer commission and the
approved referral/burn/jackpot/bank-reserve distribution.

## Purchases From the Bank

Every terrain, special-property, and development purchase from the bank is
distributed once using the raw-rule percentages:

| Destination | Share | During the match |
| --- | ---: | --- |
| Referrals | 30% | Locked for the approved referral recipients |
| Burn | 10% | Removed from playable circulation |
| Jackpot | 10% | Added to the current jackpot balance and opens a new round if the balance was zero |
| Final prize fund | 50% | Locked until final ranking settlement |

This applies to property purchases and the bank-directed remainder of
development purchases. Negative card charges are not purchases and transfer
100% to the operational bank reserve.

The distribution runs exactly once on the gross bank-directed amount. The
amounts assigned to referrals, burn, jackpot, or bank reserve are destinations,
not new bank transfers, and are not recursively split again.

Referral, burn, and jackpot shares round down to integer micro-EVA. The final
prize fund receives the complete indivisible remainder:

`final prize fund = gross - referral - burn - jackpot`

The four destinations therefore conserve the exact gross amount for presets
and custom tickets without floating-point arithmetic.

For example, a `0.04 EVA` bank-directed payment is distributed as:

- `0.012 EVA` referrals;
- `0.004 EVA` burn;
- `0.004 EVA` jackpot; and
- `0.02 EVA` final prize fund.

### Importer commission ordering

Importer commission is a player-to-player transfer and is deducted before the
remaining equipment payment reaches the bank:

1. The purchasing player pays the full scaled equipment price.
2. Each applicable Importer owner receives the commission granted by that
   property.
3. If one player owns both Importers, that player receives `20%` total.
4. The equipment price remaining after all Importer commission is the
   bank-directed amount.
5. Only that remainder is split into `30%` referrals, `10%` burn, `10%`
   jackpot, and `50%` final prize fund.

Importer commission is therefore not funded by the bank and is not deducted
from one of the four destination shares.

### Meaning of "the bank does not retain money"

The `50%` purchase share is locked for final prizes and never becomes gameplay
liquidity. A separate operational reserve funds positive card payouts, Start
rewards, and emergency asset buybacks. Negative card charges replenish that
operational reserve in full. At game end, its remaining balance is added to the
locked fund and the combined amount is paid according to the approved
final-ranking percentages.

Therefore:

`final-prize pool = locked purchase fund + operational reserve remaining at game end`

The two ledgers are deliberately separate so spending gameplay liquidity can
never consume funds already assigned to final prizes. Combining them only at
game end preserves the raw specification's principle that the bank does not
keep money after the match.

Referral and burn allocations do not return to the bank reserve or final-prize
pool. Evanopolis records their exact amounts; the external payout system owns
their destination configuration and transfers under the approved
[economy and scope signoff](v1-economy-admission-and-scope-signoff.md).

## Finite Bank and Reward Exhaustion

V1 uses one shared finite bank reserve rather
than dynamically changing card values or creating EVA during play.

Positive card rewards and Start rewards have fixed nominal values determined
by the room's gameplay scale. When one of those rewards resolves:

`actual payout = minimum of nominal reward and available bank reserve`

- If the bank can cover the reward, it pays the full nominal value.
- If the bank is positive but cannot cover the reward, it pays the remaining
  bank balance as a partial payout.
- If the bank is empty, the reward resolves with a zero payout.
- The bank balance never becomes negative and the game never creates EVA to
  satisfy a reward.
- The gameplay event and player-facing presentation must show the nominal
  reward and actual payout whenever they differ.

This exhaustion rule is necessary even if the sum of one positive-card deck is
less than the initial bank reserve. The positive deck rotates, players may pass
on all purchases, and players can cross Start repeatedly, so fixed rewards
otherwise create an unbounded liability.

The initial bank reserve is funded by the approved `10%` contribution from
every admitted ticket. During play, successful negative-card charges replenish
it in full. Purchases do not replenish operational liquidity.

This finite-bank behavior is approved as part of the card-economy and
bank-reserve rule.

## Numeric Representation

Exact proportional scaling requires at least `0.0001 EVA` precision for the
approved tiers, and base rent reaches `0.0008 EVA`. Calculations involving
percentage bonuses or purchase splits can require still smaller intermediate
values.

The implementation does not use binary floating-point values as the source of
truth and does not round monetary operations to tenths of an EVA. The server
stores authoritative balances and transaction amounts as integer micro-EVA.
The gross admission, verified net game pool, and initial 80/10/10 allocation
must be exact. Gameplay-derived ratios (including scaled prices, rents,
percentage bonuses, and importer commissions) round down only when the result
contains a fraction of one micro-EVA. The untransferred fractional remainder
stays with its source, so no ledger value is created or destroyed.

The EVA token uses 18 decimal places in the current payment contract. The game
protocol may either use those same atomic units or define a smaller fixed game
unit that exactly represents every approved price and calculation. Display
formatting should hide unnecessary trailing zeroes while retaining enough
precision to explain every balance change.

## Room and Server Contract

- The Rooms API remains authoritative for a paid room's ticket tier and amount.
- The game server reconciles the authoritative gross ticket with the verified
  `GamePlayed.netAmount`, then converts only that net pool into the player's
  starting balance, initial jackpot, initial bank reserve, and gameplay scale.
- Paid clients must not be allowed to supply a different starting balance.
- Every player in one match uses the same ticket, starting balance, price
  table, and monetary scale.
- Free-play rooms should select one of the same three economy tiers. The normal
  `0.5 EVA` tier should be the default unless a different product decision is
  recorded.
- Reconnecting players recover the existing match scale; they cannot change it
  by reconnecting with another tier.

## Current V1 Contract

The coordinated migration is complete for player-facing paid and free rooms:

- room-tier-to-EVA mapping at the trusted paid-room boundary;
- fractional fixed-point room and match values;
- board and development price derivation;
- rent, rewards, commissions, transfers, and balance comparisons;
- protocol fields and Godot display formatting;
- fixtures and tests that previously assumed the 50-EVA economy.

The server now hydrates paid tiers from trusted room metadata, all free play
uses the finite Average profile, and the protocol and Godot client exchange
exact micro-EVA integers. No client-controlled fallback economy remains.

Persisted matches use format version 7. Records from previous beta formats are
rejected rather than hydrated or converted. V1 is a clean rollout and does not
preserve active matches created under a superseded economy.

## Implementation and Remaining Acceptance Criteria

- [x] A `0.1`, `0.5`, or `1 EVA` paid ticket credits its verified 2% affiliate
  allocation and produces a net player balance of `0.0784`, `0.392`, or
  `0.784 EVA` respectively.
- [x] Each configured paid seat contributes `10%` of its verified net game pool
  to the initial jackpot and `10%` to the initial bank reserve exactly once.
- [x] The three tiers use `0.2×`, `1×`, and `2×` versions of one economy.
- [x] Prices, rent, rewards, and balance transfers preserve the raw-rule
  proportions without floating-point drift.
- [x] Positive cards and Start rewards debit the shared bank reserve, pay partially
  when necessary, and never make the reserve negative.
- [x] A reward drawn with an empty bank resolves with a zero payout and clear
  player-facing feedback.
- [x] Every bank purchase uses the approved deterministic floor-and-remainder
  split, including custom tickets after Importer commission.
- [x] Negative-card charges replenish only the operational reserve.
- [ ] At game end, the locked fund and complete remaining operational reserve
  combine into the final-prize pool; the bank retains nothing.
- [ ] A winning raffle transfers the complete jackpot balance to the winner's
  spendable balance without creating or destroying EVA.
- [ ] Later eligible contributions reopen and fund a new jackpot round.
- [x] The server rejects a paid-room ticket/starting-balance mismatch.
- [x] Snapshots and gameplay events communicate exact monetary values.
- [x] Godot shows small values clearly and consistently.
- [ ] Tests cover representative purchases, full development, rent, bonuses,
  Start rewards, commissions, bankruptcy transfers, and reconnects in all
  three tiers and representative custom tickets.

## Approved Scope

The 2% admission affiliate allocation, net-pool `80 / 10 / 10` allocation,
Average default for free play, complete
monetary scaling, dynamic display precision, integer micro-EVA protocol,
three preset labels, custom ticket range, and clean beta rollout are approved.
Jackpot, final prizes, insolvency, referral destination, and burn execution are
defined by their linked approved V1 decision documents.
