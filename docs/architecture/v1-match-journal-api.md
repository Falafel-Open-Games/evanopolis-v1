# V1 Match Journal API

Status: **approved V1 contract**  
Owner: Evanopolis game server  
Consumers: audit, analytics, support, and deterministic replay tooling

## Purpose

The journal is the compact, machine-readable sequence of authoritative match
transitions. It complements the final settlement evidence:

- settlement answers who is owed what after a paid match; and
- the journal answers which accepted actions and resulting events produced the
  authoritative state.

It is not a copy of console logs and does not persist rejected commands,
connection noise, snapshots, JWTs, browser client ids, or wallet signatures.

## Endpoint

```text
GET /v1/matches/:match_id/journal
Authorization: Bearer <EVANOPOLIS_SETTLEMENT_API_TOKEN>
```

The endpoint is available while a match is active and after it finishes. It
uses the same private operator token as the settlement evidence endpoint. The
token must never be embedded in browser code or passed in a URL.

Responses:

- `200`: current journal in ascending revision order;
- `401 unauthorized`: missing or incorrect bearer token;
- `404 match_not_found`: no persisted match with that id;
- `409 journal_incomplete`: the match predates journal capture or lacks a
  contiguous entry for every authoritative revision;
- `503 journal_api_unconfigured`: persistence or token is absent; and
- `503 persistence_unavailable`: PostgreSQL could not be read.

Successful responses use `Cache-Control: no-store`.

## Response

```json
{
  "schema_version": 1,
  "match_id": "room id",
  "mode": "paid_room",
  "player_count": 3,
  "phase": "active",
  "current_revision": 42,
  "entries": [
    {
      "schema_version": 1,
      "match_id": "room id",
      "revision": 42,
      "occurred_at": "2026-12-01T13:30:00.000Z",
      "server_build_version": "immutable source build id",
      "source": "player_command",
      "actor_player_id": "player_2",
      "action": {
        "type": "request_roll",
        "payload": {}
      },
      "events": [
        {
          "type": "dice_rolled",
          "player_id": "player_2",
          "dice": [3, 4],
          "total": 7
        }
      ],
      "state_sha256": "64 lowercase hexadecimal characters"
    }
  ]
}
```

`source` is one of:

- `seat_joined`: a new player or spectator seat changed the authoritative
  revision;
- `player_command`: a valid player command was accepted by the rules; or
- `turn_timeout`: the server resolved the active turn automatically.

Each entry stores only the action required to understand or replay the
transition and the domain events emitted by it. `state_sha256` hashes the exact
JSON serialization of `{ revision, phase, state }` after the transition. A
replay can compare this hash after every revision and stop at the first
divergence. `server_build_version` records the build that accepted that exact
transition, including any controlled server upgrade during a persisted match.

## Durability and ordering

PostgreSQL stores one journal row per `(match_id, revision)`. A state transition
and its journal entry commit in the same database transaction. If either write
fails, neither is accepted and the in-memory match returns to its prior state.

Repeated writes of the identical entry are idempotent. A different entry for
an existing revision fails closed. Ordinary reconnects, disconnect presence,
snapshot requests, and rejected commands do not create entries.

The API returns evidence only when revisions are contiguous from `1` through
`current_revision`. Evanopolis does not synthesize history for matches created
before journal capture and does not claim partial data is replayable.

## Replay inputs and boundaries

The journal contains accepted commands and timeouts. The settlement evidence
supplies the final seed reveal, commitment, dice count, jackpot draw count,
ranked wallets, and monetary allocations. Together they are sufficient input
for deterministic replay tooling built against the matching `ruleset_id` and
server source revision.

Starting with RC5, the complete UTF-8 seed reveal is the HMAC-SHA256 key.
The server generates that seed from 32 random bytes encoded as 64 hex
characters. The commitment remains SHA-256 of the revealed UTF-8 string.

For a bounded draw, compute HMAC-SHA256 over the UTF-8 message
`evanopolis:v1:rng:<domain>:<counter>:<attempt>`. Use zero-based counters
and start the attempt at zero. Interpret the whole digest as an unsigned
big-endian integer. For bound `n`, reject values at or above
`2^256 - (2^256 mod n)` and increment the attempt on rejection. The accepted
index is the digest integer modulo `n`.

- `dice:1` and `dice:2` use the roll count before the roll and bound 6. Add 1
  to each index to get its die face.
- `jackpot` uses the draw count before the draw and bound 6. The index selects
  the seat color.
- `deck:luck` and `deck:destiny` shuffle the initial card lists in definition
  order using Fisher–Yates. Walk from the final index down to 1, using
  successive counters starting at zero and a bound of the current index plus 1.

RC5 persists match state in format 8. Earlier in-progress matches
cannot be resumed on this format, since mixing RNG versions would invalidate
seed-based replay.

V1 exposes and preserves these inputs but does not ship an interactive replay
viewer or a general analytics service. Consumers must store the returned
schema version and must not infer fields from console log text.
