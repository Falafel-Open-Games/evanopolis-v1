# 0105 — Remove the Pre-Tier Economy

Status: implemented and covered by automated tests.

## Decision

Evanopolis V1 has no backward-compatibility requirement because it has not
launched. The pre-tier economy therefore has no supported runtime use.

- Every match uses an explicit finite economy profile.
- Free play always uses `average`: a `0.5 EVA` ticket scale split into `0.4
  EVA` player balance, `0.05 EVA` jackpot contribution, and `0.05 EVA` bank
  reserve contribution per player, without moving tokens.
- Paid matches derive preset or custom profiles exclusively from trusted Rooms
  API metadata.
- Start and positive-card rewards always draw from the finite bank reserve.
- Free-play clients cannot supply `ticket_eva` or `entry_fee_tier` overrides.
- The development wrapper and Godot launch configuration no longer expose the
  old integer buy-in controls.
- No persisted matches created under the removed model are migrated.

The raw `50 EVA` figures remain only as the normalized source values from which
valid profiles scale gameplay amounts. They are not a selectable match economy.

## Verification

- Game-server unit coverage verifies that default free play publishes the
  Average profile and finite reserves.
- Transport coverage verifies the fixed free-play economy and rejects obsolete
  overrides.
- The unlimited-bank branch and its test were deleted.
- Godot configuration checks, server-client scene checks, wrapper launcher
  tests, and the Web export pass without the removed launch parameters.
