# 0106 — Reject Superseded Beta Contracts

Status: implemented and covered by automated tests.

## Decision

Evanopolis V1 has no backward-compatibility requirement. Beta data and payloads
that do not satisfy the current contract are rejected rather than inferred,
adapted, or migrated.

- Persisted matches require format version 2, including the turn deadline and
  complete current rules state. Earlier match records are not restored.
- Match state always contains `jailed_player_ids`; absence is invalid instead
  of being interpreted as an empty list.
- Persisted room records require a valid `expires_at` value. Incomplete records
  are not exposed by the Rooms API.
- Paid wrapper launch payloads require the authoritative `authExpiresAt` field.
  The wrapper does not reconstruct it from the JWT.
- Room entry accepts only `game_id`; the superseded `room` query alias is not
  recognized.
- The finite V1 economy has no launch or protocol aliases for the removed
  integer buy-in model.

Third-party vendored source is not rewritten. The bundled Ethers distribution
may contain compatibility terminology internal to that dependency; it is not
an Evanopolis contract or runtime branch maintained by this repository.

## Verification

- Game-server unit and integration tests exercise only the current persisted
  match and protocol shapes.
- Rooms API tests verify current room persistence and rejection of incomplete
  records.
- Wrapper tests construct complete paid launch payloads and verify current
  reconnect behavior.
- Repository scans exclude generated and third-party bundles when auditing
  first-party source, tests, deployment configuration, and documentation.
