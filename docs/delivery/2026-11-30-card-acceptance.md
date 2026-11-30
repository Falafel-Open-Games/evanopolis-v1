# 2026-11-30 Card Rule Acceptance

## Scope

Approve the implemented V1 Luck and Destiny decks, their scaled EVA values,
their deterministic rotation, and the finite-bank payment behavior.

The approved card set contains:

- 17 Luck cards with positive raw values from 1 to 3 EVA;
- 17 Destiny cards with negative raw values from 1 to 3 EVA;
- the client-supplied event texts in English, Spanish, and Brazilian
  Portuguese;
- one immediate `eva_delta` effect per card, scaled to the room economy.

## Production Observation

Environment:

- wrapper: `https://play.evanopolis.evervaluecoin.com`, version `pskqlqmm`;
- game server: `https://game.evanopolis.evervaluecoin.com`, matching release;
- one paid two-player match played through to `GAME OVER` and `YOU WIN`.

During the match, a player with `0.035872 EVA` drew a Destiny charge of
`0.0032 EVA`. The player left the card pending until the authoritative turn
deadline expired. The server resolved the mandatory card automatically,
reduced the balance to `0.032672 EVA`, showed the payment event to the other
player, and advanced play normally.

## Automated Coverage

The server suite covers:

- deterministic separate decks and rotating drawn cards to the bottom;
- full positive-card payment while the bank reserve is sufficient;
- partial positive-card payment when the reserve is insufficient;
- zero positive-card payment when the reserve is empty;
- exact negative-card debit and bank distribution;
- game over when a negative card cannot be paid;
- automatic affordable-card resolution on timeout;
- the same game-over path for an unaffordable card on timeout.

## Result

Passed and approved as the Evanopolis V1 card and finite-bank rule.

Asset settlement after any elimination is governed separately by the V1
bankruptcy rule and is not part of this card-rule approval.
