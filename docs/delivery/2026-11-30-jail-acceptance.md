# 2026-11-30 Jail Rule Acceptance

## Scope

Validate the proposed one-skipped-turn Jail rule and its interaction with the
authoritative 90-second turn deadline on the official client-hosted AWS
environment.

Environment:

- wrapper: `https://play.evanopolis.evervaluecoin.com`, version `pskqlqmm`;
- game server: `https://game.evanopolis.evervaluecoin.com`, matching release;
- one paid two-player match played through to `GAME OVER` and `YOU WIN`.

## Observed Sequence

1. A player landed on Jail and the local action changed to `Accept jailtime`.
2. The player allowed the turn deadline to expire without taking the action.
3. The server accepted the Jail state and advanced play.
4. When the same player's next turn arrived, the action was `Serve sentence`
   rather than `Roll`.
5. The player again allowed the deadline to expire.
6. The server served the sentence, released the player, and advanced play.
7. On that player's following turn, the normal `Roll` action was available.

## Result

Passed and approved as the Evanopolis V1 Jail rule.

The test confirms that timeout cannot bypass the penalty: landing on Jail
commits the player to one skipped turn, and the sentence must be served before
normal rolling resumes. The same authoritative deadline applies to both Jail
steps.
