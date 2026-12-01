# Evanopolis V1 Final Ranking and Prize Settlement

Status: **approved V1 rule**  
Date: **2026-11-30**

This document reconciles the original rules draft, the normalized rules, the
September 22 client meeting, the approved bankruptcy rule, and the implemented
finite-bank economy. It defines the approved V1 ranking and final-prize
settlement.

## 1. Source Record

### Original raw rules

The original rules establish that:

- the objective is to finish in the Top 3;
- the Top 3 receive awards from a final prize fund accumulated during the
  match; and
- 50% of each bank purchase is allocated to the final prize fund.

The raw rules do not define the percentages paid to first, second, and third,
the treatment of a two-player match, rounding, or a durable final-standing
record.

Source: [`../spec/raw_game_rules_spec_draft.txt`](../spec/raw_game_rules_spec_draft.txt)

### Normalized rules and client meeting

The normalized rules and September 22 meeting establish that:

- the match ends when only one solvent player remains;
- that player finishes first;
- the other positions are the reverse of elimination order; and
- the Top 3 receive shares of the final prize fund.

Both sources explicitly leave the percentages and the two-player distribution
undefined.

Sources:

- [`../spec/game_rules_v1_normalized.md`](../spec/game_rules_v1_normalized.md)
- [`../demo/2026-09-22-client-meeting.md`](../demo/2026-09-22-client-meeting.md)

### Implemented economy baseline

The match maintains two separate server-authoritative ledgers:

- `final_prize_fund_micro`, funded by 50% of purchases and locked during play;
- `bank_reserve_micro`, finite operating liquidity funded initially by tickets
  and replenished in full by negative-card charges.

The operational reserve funds positive cards, Start rewards, and emergency
asset buybacks. The remaining reserve joins the locked fund when gameplay ends.

The current server declares the last active player as winner, but it does not
persist complete standings or settle the reserve.

Source: [`buy-in-scaling-proposal.md`](buy-in-scaling-proposal.md)

## 2. Final Ranking

Every elimination is appended exactly once to an authoritative elimination
order. Commands, automatic timeout resolution, and bankruptcy are serialized
by the server, so two players never share one finishing position.

When only one active player remains:

1. The remaining player finishes first.
2. The last eliminated player finishes second.
3. The previous eliminated player finishes third.
4. Earlier eliminated players continue in reverse elimination order through
   the final position.

For example, if a four-player match eliminates B, then D, then C, the final
ranking is A first, C second, D third, and B fourth.

Disconnection does not affect ranking. A disconnected player remains active
and follows the same turn-timeout and bankruptcy rules as a connected player.

## 3. Final Prize Fund

The final prize fund is the locked purchase-funded ledger plus the complete
operational bank reserve remaining after the action that ends the match has
fully resolved:

`settlement fund = final_prize_fund_micro + bank_reserve_micro at game end`

The final obligation, liquidation, bankruptcy transfer, and any resulting
operating-reserve movement are completed before this amount is captured. Once
captured, both ledgers become zero and the complete combined amount is settled.
The bank keeps no remainder.

The jackpot remains a separate ledger during play. Under the V1 jackpot
decision, any unawarded balance is transferred into the locked final prize fund
at match end and is therefore included in ranking awards. A jackpot already won
during play is ordinary player balance. Referral and burn ledgers remain
excluded.

## 4. Prize Percentages

For matches with three or more players, the final prize fund is divided:

- first place: 50%;
- second place: 30%; and
- third place: 20%.

All remaining positions receive zero from the final prize fund.

For a two-player match, the absent third-place share is divided equally between
the two existing prize positions:

- first place: 60%; and
- second place: 40%.

The `50 / 30 / 20` and `60 / 40` percentages are approved V1 completion
decisions. They are not values found in the source documents. They were selected
because they reward winning, preserve meaningful awards for the other required
positions, use the complete funded pool, and are simple to explain and audit.

## 5. Exact Integer Allocation

Every calculation uses integer micro-EVA. The complete fund must be allocated
without creating value, losing a remainder, or depending on floating point.

For three or more players:

1. `third = floor(fund × 20 / 100)`
2. `second = floor(fund × 30 / 100)`
3. `first = fund - second - third`

For two players:

1. `second = floor(fund × 40 / 100)`
2. `first = fund - second`

First place therefore receives any indivisible micro-EVA remainder. The sum of
all awards always equals the exact final prize fund.

If the reserve is empty, standings are still finalized and every award is zero.

## 6. Settlement Semantics

Final ranking and prize allocation occur atomically with match completion and
exactly once.

- The match phase becomes `finished`.
- Complete standings and prize awards become durable match state.
- The final prize reserve becomes zero.
- No later command, reconnect, timeout, or server retry may allocate the fund
  again.
- Final-prize awards are recorded separately from end-of-game gameplay
  balances and property ownership.

The ranking depends only on survival and elimination order. Remaining EVA,
property value, connection state, and jackpot results do not break ties or
change positions.

Free play records the same ledger-only awards. For paid play, Evanopolis stores
the authoritative final settlement and exposes it through an authenticated,
read-only query API. The external payout system consumes that record and must
never recompute rankings or percentages from transient events.

Evanopolis does not sign, submit, retry, monitor, or confirm on-chain payout,
referral, or burn transactions. Transaction execution state is owned entirely
by the consuming system and is outside this project's delivery scope.

## 7. Authoritative State and Events

Match state must persist enough information to recover ranking before and after
game end:

- elimination order, including each `player_id` exactly once;
- final standings containing every player and rank;
- each Top 3 final-prize award in micro-EVA;
- the captured final prize fund;
- whether final-prize settlement has completed; and
- the existing winner, end reason, and match phase.

The game-end transition should emit a settlement event containing at least:

- `type: final_prizes_settled`;
- the total fund in micro-EVA;
- ordered standings;
- each ranked player's award in micro-EVA; and
- the settlement reason `last_player_standing`.

The final snapshot is the recovery authority. Reconnecting clients must render
the same standings and awards without requiring the original elimination or
settlement events.

## 8. Client Presentation

After the final gameplay resolution, every player and spectator sees one final
results presentation with:

- the match winner;
- complete finishing order;
- first-, second-, and third-place awards;
- the total final prize fund; and
- zero awards shown clearly when the reserve was exhausted.

The local player may still see `YOU WIN` or `GAME OVER`, but those messages must
not replace the complete standings. The presentation is read-only and does not
require acknowledgement to make settlement authoritative.

## 9. Implementation Slice

The minimum complete implementation is listed below. Items 1 through 6 and the
server-side snapshot/reconnect portion of item 8 are implemented. Client
presentation, the authenticated settlement API, and their end-to-end
acceptance remain open.

1. Persist elimination order when bankruptcy eliminates a player.
2. Derive complete standings when only one active player remains.
3. Combine and zero the locked final prize fund and remaining operational reserve atomically.
4. Calculate exact `50 / 30 / 20` or `60 / 40` integer awards.
5. Persist the final settlement and expose it in snapshots.
6. Emit one semantic final-prize settlement event.
7. Add the complete results presentation to Godot.
8. Make reconnect and replay consume the final snapshot without settling again.
9. Expose the stored paid-match settlement through an authenticated read-only API.
10. Add focused server, protocol, client, reconnect, and idempotency tests.

This slice does not change the bankruptcy, jackpot, referral, burn, admission,
or ticket-pricing rules.

## 10. Acceptance Criteria

The V1 ranking and final-prize settlement are complete when all of the following
are demonstrated:

- every supported room size from two through six players produces the correct
  complete standings;
- disconnect and timeout do not independently change ranking;
- a three-or-more-player match awards exactly `50 / 30 / 20`;
- a two-player match awards exactly `60 / 40`;
- indivisible micro-EVA remainder goes to first place;
- all awards sum exactly to the captured reserve;
- the reserve is zero after settlement;
- an empty reserve produces valid standings and zero awards;
- the jackpot, referral, and burn ledgers are not included in the fund;
- every client and spectator sees the same results;
- reconnect after game end restores the same final results;
- duplicate commands, retries, or server recovery cannot settle twice; and
- paid settlement exposes one durable, idempotent payout instruction.

## 11. Client Notification

The implementation can be communicated as:

> Evanopolis V1 ranks players by survival: the last solvent player finishes
> first and earlier positions follow the reverse order of elimination. At game
> end, the locked purchase-funded prize ledger combines with the complete
> remaining operational reserve. In
> matches with three or more players it is divided 50% / 30% / 20% among the
> Top 3; in two-player matches it is divided 60% / 40%. Calculations use exact
> micro-EVA, first place receives any indivisible remainder, and the final
> settlement is stored so reconnects and payout retries cannot pay twice.

