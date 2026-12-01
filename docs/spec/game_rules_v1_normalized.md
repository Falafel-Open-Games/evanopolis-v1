# Evanopolis V1 Rules Spec

This document is the programmer-facing normalized rules draft for the client's
current intended game.

Source of intent:
- `raw_game_rules_spec_draft.txt`

This document preserves the client intent where it is clear, and marks missing
or contradictory rules explicitly.

## 1. Product Shape

Evanopolis V1 is a turn-based economic board game with:
- purchasable terrain tiles
- property development through mining infrastructure
- purchasable special properties that modify income or purchases
- chance-style card spaces (`Suerte`, `Destino`)
- a buy-in based room economy in `EVA`
- bank purchase revenue splits into jackpot, referrals, burn, and final prizes
- a final ranking payout model where the top 3 players receive prizes

Do not infer unspecified rules from classic Monopoly; only rules explicitly defined here or later approved by the client should be implemented.

## 2. Core Data Model

Recommended server-authoritative entities:
- `match`
- `player`
- `board_space`
- `terrain_tile`
- `special_property`
- `city_group`
- `card`
- `bank`
- `jackpot`
- `prize_pool`
- `turn_state`

Recommended board model:
- circular array of 36 positions

## 3. Board Layout

The board contains 36 spaces.

### 3.1 Vertex Spaces

There are 6 special vertex spaces in clockwise order:
1. `Salida`
2. `Suerte`
3. `Destino`
4. `Cárcel`
5. `Suerte`
6. `Destino`

### 3.2 Side Layout

Each of the 6 sides contains 5 spaces in this order:
1. terrain
2. terrain
3. special property
4. terrain
5. terrain

### 3.3 Approved V1 Board Order

The approved V1 board starts at `Salida` and proceeds clockwise.

| Index | Space | Type | Price |
| --- | --- | --- | --- |
| 0 | Salida / Start | vertex | - |
| 1 | Caracas | terrain | 1 EVA |
| 2 | Caracas | terrain | 1 EVA |
| 3 | Importadora 1 / Importer 1 | special property | 5 EVA |
| 4 | Caracas | terrain | 1 EVA |
| 5 | Caracas | terrain | 1 EVA |
| 6 | Suerte / Luck | vertex | - |
| 7 | Asunción / Asuncion | terrain | 2 EVA |
| 8 | Asunción / Asuncion | terrain | 2 EVA |
| 9 | Subestación 1 / Substation 1 | special property | 6 EVA |
| 10 | Asunción / Asuncion | terrain | 2 EVA |
| 11 | Asunción / Asuncion | terrain | 2 EVA |
| 12 | Destino / Destiny | vertex | - |
| 13 | Ciudad del Este | terrain | 2 EVA |
| 14 | Ciudad del Este | terrain | 2 EVA |
| 15 | Taller Propio / Private Workshop | special property | 8 EVA |
| 16 | Ciudad del Este | terrain | 2 EVA |
| 17 | Ciudad del Este | terrain | 2 EVA |
| 18 | Cárcel / Jail | vertex | - |
| 19 | Minsk | terrain | 3 EVA |
| 20 | Minsk | terrain | 3 EVA |
| 21 | Importadora 2 / Importer 2 | special property | 5 EVA |
| 22 | Minsk | terrain | 3 EVA |
| 23 | Minsk | terrain | 3 EVA |
| 24 | Suerte / Luck | vertex | - |
| 25 | Siberia | terrain | 3 EVA |
| 26 | Siberia | terrain | 3 EVA |
| 27 | Subestación 2 / Substation 2 | special property | 6 EVA |
| 28 | Siberia | terrain | 3 EVA |
| 29 | Siberia | terrain | 3 EVA |
| 30 | Destino / Destiny | vertex | - |
| 31 | Texas | terrain | 4 EVA |
| 32 | Texas | terrain | 4 EVA |
| 33 | Planta de Refrigeración / Cooling Plant | special property | 10 EVA |
| 34 | Texas | terrain | 4 EVA |
| 35 | Texas | terrain | 4 EVA |

Server definitions should expose stable ids and multilingual labels for board
spaces. The `label` value follows the approved board/spec display label, but
clients should use localized labels for language selection and should not
hardcode display strings as identifiers.

Terrain display labels repeat the city name on purpose. Use `space_id` values
such as `terrain_caracas_1` through `terrain_caracas_4` when a unique terrain
reference is needed.

### 3.4 Totals

- 24 terrain tiles
- 6 special properties
- 6 vertex spaces
- 36 total spaces

## 4. Terrain Groups

There are 6 cities, each with 4 terrain tiles.

Base terrain purchase values:
- Caracas: `1 EVA`
- Asunción / Asuncion: `2 EVA`
- Ciudad del Este: `2 EVA`
- Minsk: `3 EVA`
- Siberia: `3 EVA`
- Texas: `4 EVA`

The exact V1 board indices are fixed in section 3.3.

## 5. Terrain Development

Each terrain tile can contain:
- 1 hydro container costing `2 EVA`
- 1 to 4 machine lots
- each machine lot represents 50 machines
- each machine lot costs `1 EVA`
- maximum machine count per tile: `200`
- maximum development level: `5`

### 5.1 Development Levels

Level meanings:
- Level 0: empty terrain
- Level 1: container only
- Level 2: container + 1 machine lot
- Level 3: container + 2 machine lots
- Level 4: container + 3 machine lots
- Level 5: container + 4 machine lots

Important inferred invariant:
- machine lots require the container to exist first

Approved V1 decision:
- each order buys exactly one next development level
- the container is ordered first, followed by one machine lot per order

## 6. Invested Value Per Terrain

For rent calculations, each terrain tracks `total_invested_value`:

`total_invested_value = terrain_base_value + container_cost_if_present + machine_lot_cost_total`

Examples:
- Caracas fully developed: `1 + 2 + 4 = 7 EVA`
- Texas fully developed: `4 + 2 + 4 = 10 EVA`

## 7. Base Rent Formula

Base rent depends on development level and total invested value.

| Level | Infrastructure | Rent Percentage |
| --- | --- | --- |
| 0 | Empty terrain | 50% |
| 1 | Container | 60% |
| 2 | 1 lot / 50 rigs | 70% |
| 3 | 2 lots / 100 rigs | 80% |
| 4 | 3 lots / 150 rigs | 90% |
| 5 | 4 lots / 200 rigs | 100% |

Base formula:

`base_rent = total_invested_value * level_percentage`

Interpretation note:
- level 0 terrain still charges rent at 50% of terrain base value

Numeric policy:
- rent is represented as a decimal EVA amount, not floored to whole EVA
- static rent table values are normalized to one decimal place
- later authoritative money-transfer logic should use the same decimal policy
  unless room buy-in scaling requires a more precise fixed-point unit

## 8. Monopoly Bonus

If a player owns all 4 terrain tiles in a city and all 4 are level 5:

`monopoly_rent = base_rent * 2`

This multiplier applies before global and local bonus multipliers.

Approved V1 decision:
- there is no lesser ownership-only bonus; doubling requires all four terrain
  tiles at level 5

## 9. Special Properties

There are 6 special properties, all purchased from the bank.

### 9.1 Importadora 1

- purchase price: `5 EVA`
- effect: enables purchase of containers and machines
- owner receives 10% commission from all equipment purchases by any player
- implementation addendum pending client approval:
  - development orders remain available without an Importadora for the current
    playable build
  - Importadora gating is deferred for a future version
  - the Importadora 1 owner receives 10% commission from all equipment
    purchases

### 9.2 Subestacion 1

- purchase price: `6 EVA`
- effect: `+10%` global profitability modifier on final rent
- implementation addendum pending client approval:
  - provisional V1 decision: terrain owned by the Subestacion 1 owner collects
    +10% rent

### 9.3 Taller Propio

- purchase price: `8 EVA`
- effect: `+10%` local rent modifier for all terrain tiles in the city where it is located
- implementation addendum pending client approval:
  - ~~`+10%` local rent modifier for all terrain tiles in the city where it is located~~
  - provisional V1 decision: `+10%` rent modifier for all terrain tiles owned
    by the Taller Propio owner

### 9.4 Importadora 2

- purchase price: `5 EVA`
- effect: if a player owns Importadora 1 and Importadora 2, equipment commissions become `20%`
- implementation addendum pending client approval:
  - provisional V1 decision: Importadora 2 owner receives 10% commission from
    all equipment purchases
  - if the same player owns Importadora 1 and Importadora 2, that player's
    equipment commission becomes 20%

### 9.5 Subestacion 2

- purchase price: `6 EVA`
- effect: if a player owns Subestacion 1 and Subestacion 2, global profitability becomes `+30% total`
- implementation addendum pending client approval:
  - provisional V1 decision: Subestacion 2 gives its owner +10% rent
  - if the same player owns Subestacion 1 and Subestacion 2, terrain owned by
    that player collects +30% rent total

### 9.6 Cooling Plant

- purchase price: `10 EVA`
- effect: `+10%` local rent modifier for the city where it is located
- implementation addendum pending client approval:
  - ~~`+10%` local rent modifier for the city where it is located~~
  - provisional V1 decision: `+10%` rent modifier for all terrain tiles owned
    by the Cooling Plant owner
- naming note: the raw draft uses the canonical English/source name
  `Cooling Plant`; the Spanish display label is `Planta de Refrigeración`.

## 10. Rent Modifier Order

The raw draft says bonuses are multiplicative and gives this high-level formula:

`final_rent = base_rent * global_bonus * city_bonus`

Raw-spec normalized order:
1. calculate `base_rent` from invested value and level
2. apply monopoly bonus if eligible
3. apply global bonus multiplier
4. apply local city bonus multiplier

Provisional V1 implementation:
1. calculate `base_rent` from invested value and level
2. calculate one owner rent bonus bucket:
   - one substation: `+10%`
   - both substations: `+30%`
   - Taller Propio: `+10%`
   - Cooling Plant: `+10%`
3. apply `final_rent = base_rent * owner_bonus_multiplier * monopoly_multiplier`
4. round final rent to one decimal place

Approved V1 decision:
- both Substations produce `+30%` total rather than two separate bonuses
- Workshop and Cooling Plant each add `+10%` to all terrain owned by their owner
- bonuses become active immediately on purchase and combine in the implemented
  owner bonus bucket
- development is not gated by Importer ownership

## 11. Equipment Purchase Gating

Normalized assumption from draft wording:
- players may only buy containers and machine lots if at least one player owns
  the relevant importadora ability
- actual purchase access is unlocked by `Importadora 1`
- owning both importadoras increases commission rate but does not change the
  equipment catalog itself

Provisional V1 implementation:
- development ordering is not gated by Importadora ownership
- Importadoras affect equipment purchases through commission payments only

Approved V1 decision:
- development orders are remote portfolio actions and do not require an
  Importer or a specific board position
- a player may order development only while another player is taking their turn
- each player may have at most two pending orders and normally at most one
  pending order per terrain
- if only one owned terrain remains below level 5, both pending orders may
  target that terrain
- pending orders are delivered at the beginning of the ordering player's next
  turn

## 12. Turn Flow

Each turn currently normalizes to:
1. roll 2 dice
2. move forward by the total
3. resolve pass-through `Salida` reward if crossed
4. resolve landing space
5. if the landing space is purchasable and available, offer purchase
6. if the landing space is owned by another player and rent applies, require
   the active player to pay rent before ending the turn
7. if the landing space is `Suerte` or `Destino`, draw and resolve a card
8. if the landing space is `Salida`, apply exact-landing bonus
9. end turn

Approved V1 decision:
- doubles have no extra effect and do not grant another turn
- current card effects do not trigger additional movement or purchase windows

## 13. Salida Rules

When a player passes `Salida`:
- gain `2 EVA`
- gain `1` free jackpot spin

When a player lands exactly on `Salida`:
- gain `1 EVA` additional
- total reward for exact landing after passing logic: `3 EVA`

The approved V1 jackpot uses one automatic six-segment draw with a `1/6` chance
to win the complete funded pool. A loss preserves the pool, later contributions
reopen it after a win, and an unawarded balance at game end transfers to the
winner. See
[`docs/rules/jackpot-v1-decision.md`](../rules/jackpot-v1-decision.md).

## 14. Suerte and Destino

Board spaces for `Suerte` and `Destino` exist, but the card systems are not
specified in the raw draft.

Implementation planning:
- [`../architecture/suerte_destino_card_plan.md`](../architecture/suerte_destino_card_plan.md)

Implementation status:
- cannot be implemented yet without a card list and resolution rules

Required missing definitions:
- card deck contents
- deck sizes
- shuffle policy
- whether decks are separate or shared
- whether cards persist in hand or resolve immediately
- whether there are keepable cards such as jail release cards

## 15. Carcel

`Carcel` exists on the board, but no rules are defined for it.

Implementation status:
- Provisional demo behavior implemented; client approval required before
  treating this as final.

Provisional implementation addendum, client approval needed:
- Landing on `Carcel` sends the player to jail.
- A jailed player skips their next turn.
- On that next turn, the player cannot roll and must use `SERVE SENTENCE`.
- Serving the sentence clears jail state and advances the turn.
- No fines, doubles rolls, jail-release cards, or card-triggered jail movement
  exist yet.

Required missing definitions:
- what sends a player to jail
- what happens when landing on jail normally
- whether jailed players skip turns
- how players leave jail
- whether fines or cards apply

## 16. Room Buy-In

Base room buy-in:
- default `50 EVA` per player

Approved V1 room economy:
- paid rooms use Cheap (`0.1 EVA`), Average (`0.5 EVA`), Deluxe (`1 EVA`), or a
  custom ticket from `0.01` through `1000 EVA` with at most two decimals
- the payment contract credits `2%` of each paid ticket to its affiliate
  program; the verified `98%` net game pool allocates `80%` player balance,
  `10%` initial jackpot, and `10%` initial bank reserve
- free play uses the Average gameplay economy without moving tokens
- room metadata is authoritative and mismatched joins are rejected

Raw scaling formula:
- `new_value = base_value * (player starting balance / 50)`

Approved V1 scaling:
- every fixed gameplay EVA value scales from the player's allocated starting
  balance relative to the raw `50 EVA` economy
- percentages and non-monetary quantities do not scale
- all authoritative calculations use integer micro-EVA

## 17. Bank Inventory Value

The bank initially owns:
- terrain value: `60 EVA`
- special properties: `40 EVA`
- containers: `48 EVA`
- machine lots: `96 EVA`
- total theoretical value: `244 EVA`

Interpretation:
- this appears to be a bookkeeping statement of total purchasable asset value,
  not a cash reserve system

## 18. Bank Money Handling

The primary economic rule is:
- the bank does not retain money from purchases

Current implementation status:
- bank-side referral, burn, jackpot, and reserve ledgers are authoritative match
  state
- external referral and burn settlement remains to be implemented

Any purchase made from the bank is split as follows:
- `10%` to jackpot
- `30%` to referrals
- `10%` to burn
- `50%` to final prize pool

Example for an `8 EVA` purchase:
- jackpot: `0.8 EVA`
- referrals: `2.4 EVA`
- burn: `0.8 EVA`
- final prize pool: `4 EVA`

Approved V1 decision:
- Importer commission is paid before the remaining bank-directed amount is split
- the settlement record identifies exact referral and burn allocations; an
  external system owns destination configuration and transfer execution
- referral, burn, and jackpot shares round down to integer micro-EVA; the final
  prize fund receives the remainder so the gross amount is conserved
- only purchases use this split; negative cards replenish the operational bank
  reserve in full
- the final prize fund is locked during play, while the operational reserve
  funds positive cards, Start rewards, and emergency asset buybacks

## 19. Rent Transfers

When one player pays rent to another:
- the owner receives 100% of the rent
- the bank receives no commission

Current implementation status:
- rent payment transfers EVA directly from payer to owner
- if the payer cannot afford full rent, payment is rejected with
  `insufficient_eva`
- if the payer cannot afford full rent, the server performs the approved
  automatic-liquidation preflight; a solvent player receives
  `request_resolve_insolvency` and liquidates only enough assets to pay, while
  an insolvent player receives `request_declare_bankruptcy` and transfers their
  remaining EVA and complete portfolio to the rent owner
- if that elimination leaves only one active player, the match ends immediately
  and the last active player is the winner

### 19.1 Automatic Liquidation and Insolvency

Source addendum:
> "si debe ser game over y las propiedades que tenga y dinero que tenga va para el jugador dueño del terreno" -- Icarus from Telegram at 4:55 PM BRT of August 19, 2026

V1 rule:
- if a player cannot pay a mandatory obligation from their balance, the server
  first calculates whether automatic asset liquidation can fund it in full
- if liquidation can fund it, pending development orders, delivered machine
  lots, containers, terrain, and special properties are liquidated in the
  approved deterministic order only until the payment becomes affordable
- delivered assets return 50% of purchase price; undelivered paid orders return
  their full recorded price
- if total liquidation value is insufficient, no intermediate liquidation is
  performed and the player reaches game over
- for player-owned debt, remaining EVA, properties, delivered development, and
  pending orders transfer to the creditor
- for bank debt, remaining EVA returns to bank settlement, properties return to
  the bank, delivered development is removed, and pending orders are cancelled
- no player-selected mortgage, loan, persistent debt, voluntary sale, or partial
  payment is used in V1
- future turns skip eliminated players
- when only one active player remains after an elimination, the match ends
  immediately

The complete ordering, dependency, tie-breaking, creditor, and acceptance rules
are defined in
[`docs/rules/v1-insolvency-and-asset-liquidation.md`](../rules/v1-insolvency-and-asset-liquidation.md).

## 20. Match Objective and Endgame

Agreed V1 objective and endgame:
- remain solvent and outlast the other players
- the match ends when only one active player remains
- the server emits `game_ended` with `reason: "last_player_standing"` and the
  winning `player_id`
- the match phase becomes `finished`
- no gameplay actions are available after the match is finished
- final positions are determined in reverse bankruptcy order
- the remaining active player finishes first, the last eliminated player
  finishes second, and the previous eliminated player finishes third
- the top 3 receive prizes from the final prize pool

The approved V1 completion rule defines `50% / 30% / 20%` for matches with
three or more players, `60% / 40%` for two-player matches, exact micro-EVA
rounding, persistent elimination order, and idempotent final settlement. See
[`docs/rules/v1-final-ranking-and-prize-settlement.md`](../rules/v1-final-ranking-and-prize-settlement.md).

Current implementation status:
- the winner and last-player-standing end are implemented
- second- and third-place rankings are not yet stored as match state
- final-prize payouts are not implemented

## 21. V1 Rules Signoff

The blocking rule questions in the original normalized draft are resolved by
the approved V1 rulebook and its linked decision documents.

## 22. Implementation Guidance

The approved rulebook is the implementation authority. Historical raw-spec
gaps and superseded provisional behavior do not reopen V1 scope decisions.

## 23. Normalized Assumption Policy

Any future unresolved rule introduced by an explicit rulebook revision must be
tagged in code and docs as one of:
- `CLIENT_DECISION_REQUIRED`
- `TEMPORARY_V1_ASSUMPTION`
- `NOT_IMPLEMENTED`

That prevents prototype behavior from silently becoming the production ruleset.
