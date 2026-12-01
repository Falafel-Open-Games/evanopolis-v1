# Evanopolis V1 Jackpot Decision

Status: **approved V1 rule**  
Date: **2026-11-30**

This document reconciles the original rules draft, the normalized rules, the
September 22 client meeting, and the economy already implemented in the game.
It defines the approved V1 jackpot behavior.

The rule is intentionally conservative. It preserves every jackpot requirement
that was actually supplied or agreed, avoids inventing a prize table, does not
introduce another player decision or turn-blocking state, and keeps all results
authoritative and reproducible on the server.

## 1. Source Record

### Original raw rules

The raw rules establish that:

- Evanopolis includes a progressive jackpot.
- Passing `SALIDA` awards one free jackpot attempt.
- Landing exactly on `SALIDA` adds the extra Start EVA reward; it does not
  award a second jackpot attempt.
- Ten percent of each bank purchase funds the jackpot.

The raw document does not define odds, a prize table, whether every attempt
wins, how much a winner receives, how the jackpot restarts, or what happens to
an unclaimed balance when the match ends.

Source: [`../spec/raw_game_rules_spec_draft.txt`](../spec/raw_game_rules_spec_draft.txt)

### Normalized rules

The normalized rules preserve the free attempt for passing Start and the 10%
purchase allocation. They explicitly identify the complete jackpot mechanic as
an unanswered question and warn against treating an inferred mechanic as an
approved rule.

Source: [`../spec/game_rules_v1_normalized.md`](../spec/game_rules_v1_normalized.md)

### September 22 client meeting

The meeting record adds the following client decisions:

- The prize must come from match buy-ins rather than an external jackpot.
- A draw happens inside the game whenever a player passes or lands on Start.
- The draw must have a roulette or another clear animated visual cue.

The meeting leaves the exact jackpot allocation and draw behavior unspecified.

Source: [`../demo/2026-09-22-client-meeting.md`](../demo/2026-09-22-client-meeting.md)

### Implemented baseline

The server now:

- allocates 10% of every paid seat's ticket to the initial jackpot;
- exposes an authoritative `jackpot_balance_micro` in match snapshots;
- adds 10% of each bank-directed gameplay payment to that balance;
- records one jackpot attempt when a player passes or lands exactly on Start;
- resolves the attempt from a private, domain-separated deterministic stream;
- transfers and resets the complete pool on a win;
- transfers any remaining pool to the final prize fund when the match ends;
- emits authoritative draw and final-settlement events; and
- keeps the private match seed hidden during play and reveals it after the match.

The Godot client presents each funded draw through the sequential server-event
presentation queue and records both draw results and final settlement in its
event history.

Source: [`buy-in-scaling-proposal.md`](buy-in-scaling-proposal.md)

## 2. V1 Rule

### Trigger

One jackpot draw occurs automatically when movement passes Start or lands
exactly on Start.

- One movement can trigger at most one draw.
- Exact landing does not grant a second draw.
- The separate Start EVA reward remains unchanged.
- A draw only occurs when the jackpot balance is greater than zero.

The draw is resolved as part of the roll command. It does not wait for player
input and does not pause or reset the turn deadline.

### Odds

The V1 roulette has six equal outcomes:

- one `JACKPOT` outcome;
- five `NO PRIZE` outcomes.

The probability of winning is therefore exactly `1/6` per eligible draw.

This is an approved V1 completion decision, not a value found in the source
documents.
Six equal outcomes were chosen because they are easy to explain, display,
test, and verify; they provide a real progressive jackpot without requiring an
invented multi-prize payout table.

### Prize

A winning draw transfers the entire current jackpot balance to the active
player's spendable match balance.

- The jackpot balance becomes zero atomically with the transfer.
- No EVA is created or destroyed by the draw.
- The awarded EVA behaves like any other player balance after the transfer.
- A losing draw leaves the jackpot balance unchanged.

There are no partial jackpot prizes in V1.

### Recurring rounds

After a win, later qualifying contributions begin a new jackpot round
automatically. The jackpot is available again as soon as its balance is
positive. There is no minimum balance beyond one micro-EVA.

### Match end

If the match ends with a positive jackpot balance that was never awarded, the
remaining jackpot is transferred into the locked final prize fund before
ranking settlement.

This is an approved V1 completion decision, not a rule supplied by the client.
It avoids orphaning match-funded EVA without granting the winner a second,
unsorted windfall. A jackpot has an individual winner only when the roulette
actually selects that player's segment.

### Elimination

There are no pending jackpot claims. Every eligible attempt resolves
immediately. A prize already won is ordinary player balance and follows the
same bankruptcy behavior as the rest of that player's balance.

## 3. Funding Rule

V1 retains the funding that is already implemented:

1. Each paid seat contributes 10% of its ticket to the initial jackpot.
2. Ten percent of each terrain, special-property, or development purchase from
   the bank is added to the jackpot.

Negative-card charges replenish the operational reserve and do not fund the
jackpot. Rent paid directly to another player also does not fund it.

This combines the meeting decision that the jackpot comes from match buy-ins
with the raw rule that bank purchases continually fund the progressive pool.

## 4. Authoritative and Verifiable Resolution

The server is the only authority for a jackpot result.

- Add a persisted `jackpot_draw_count` to match state.
- Derive each result deterministically from the private match seed and the draw
  index using a jackpot-specific domain such as
  `seed:jackpot:<jackpot_draw_count>`.
- Do not reuse the dice result or consume the dice counter.
- Increment the draw count exactly once for every funded eligible draw.
- Reveal no seed material during an active match.
- After game end, the existing seed reveal allows the complete draw sequence to
  be independently verified against the initial seed commitment.

Separating the jackpot RNG domain from dice and cards prevents one sequence
from changing another and keeps deterministic tests and replays stable.

## 5. Events and Snapshot

The authoritative result event should include at least:

- `type: jackpot_drawn`;
- `player_id`;
- `draw_index`;
- `winning_segment` in the range `0..5`;
- `won`;
- `awarded_micro`;
- `jackpot_balance_after_micro`.

When a remaining balance is moved at game end, emit a separate
`jackpot_transferred_to_final_prize_fund` event with the amount, resulting final
prize fund, and reason `match_ended`.

The public snapshot should include `jackpot_draw_count` and the current
`jackpot_balance_micro`. It must not expose the next result.

## 6. Client Presentation

The funded draw animation is shown only to the active player who triggered it.
Other players and spectators are not interrupted; they receive a toast only
when the draw awards the jackpot. Every draw remains available in event history.

Minimum V1 presentation:

- a six-segment roulette overlay using the six seat colors;
- only the active player's segment is labelled, while the other five colors
  are unlabelled no-prize outcomes;
- an animation that lands on the server-provided segment;
- the current jackpot amount;
- a clear win or no-prize result;
- a win message showing the exact awarded EVA amount.

The animation is presentational only. It must never calculate, select, delay,
or change the authoritative result. Gameplay state may already be resolved on
the server while the client presents the animation.

The roulette should be brief and non-interactive. It must not require an
acknowledgement and must not create a new pending action that can consume the
turn timer.

## 7. Explicit V1 Non-Goals

V1 does not include:

- configurable jackpot odds;
- multiple prize tiers;
- fixed consolation prizes;
- player-paid extra spins;
- stored free-spin inventory;
- choosing when to use a draw;
- jackpot cards;
- an external or cross-match jackpot;
- on-chain settlement performed directly by the roulette UI;
- operator-selected outcomes.

Each Start crossing uses its one draw immediately. These exclusions keep the
implementation small and remove timing, inventory, abuse, and settlement edge
cases that are absent from the supplied rules.

## 8. Implementation Slice

The minimum complete implementation is:

1. Add and persist `jackpot_draw_count`.
2. Add a deterministic, domain-separated six-outcome jackpot draw helper.
3. Resolve one draw during Start-crossing movement when the pool is funded.
4. Transfer the full pool on a win and reset it to zero.
5. Reuse later contributions to reopen the pool.
6. Transfer a remaining pool to the final prize fund at match end.
7. Publish snapshot fields and result events.
8. Add the non-interactive six-segment Godot roulette presentation.
9. Add server, persistence, timeout, reconnect, observer, and presentation
   tests.
10. Add jackpot cases to the production acceptance checklist.

This slice does not require a new API service, wallet transaction, room option,
player command, or database table.

## 9. Acceptance Criteria

The V1 jackpot is complete when all of the following are demonstrated:

- passing Start with a funded pool produces exactly one authoritative draw;
- landing exactly on Start also produces exactly one draw;
- a losing draw preserves the full pool;
- a winning draw transfers the exact full pool and leaves zero;
- a later contribution reopens the pool;
- an empty pool produces no draw or roulette;
- reconnecting during presentation restores the already-resolved state without
  drawing again;
- spectators see the same result as players;
- timeout behavior cannot skip, repeat, or alter a draw;
- game end transfers any remaining pool to the final prize fund exactly once;
- the revealed seed reproduces every jackpot result after the match;
- free play uses the same rules with ledger-only EVA;
- paid play never creates value beyond the funded match ledger.

## 10. Client Notification

The implementation can be communicated as:

> For Evanopolis V1 we completed the progressive jackpot using the existing
> match-funded economy. Passing or landing on Start automatically spins a
> six-segment roulette with a 1-in-6 chance to win the entire current jackpot.
> Losing attempts preserve the pool, later contributions reopen it after a win,
> and any balance still unclaimed when the match ends joins the final prize
> fund. The server determines every result from the committed private match
> seed, and the revealed seed makes the sequence verifiable after the game.

Any different odds, prize table, leftover treatment, or interactive spin model
requested later is a post-V1 rule change rather than an ambiguity in this V1
implementation.
