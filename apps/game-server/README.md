# Evanopolis Game Server

This app is the first TypeScript implementation of the Evanopolis V1
server-authoritative match loop.

## Stack

- Node.js 24+
- TypeScript, strict mode
- Node's built-in test runner
- Plain JSON over WebSocket for match commands, definitions, events, and
  snapshots

The first slice avoids application frameworks. The WebSocket transport is a
thin adapter around the tested match/session core.

## Architecture

The app follows the boundary in
[`docs/architecture/minimal_multiplayer_core.md`](../../docs/architecture/minimal_multiplayer_core.md).
The WebSocket JSON protocol contract is documented in
[`docs/architecture/game_server_protocol.md`](../../docs/architecture/game_server_protocol.md).

Current source layout:

```text
src/
  multiplayer-core/
    match-registry.ts
    match-session.ts
    types.ts
    websocket-server.ts
  evanopolis-rules/
    board-v1.ts
    debug-logs.ts
    evanopolis-rules-adapter.ts
    room-options.ts
test/
  multiplayer-core/
  evanopolis-rules/
  transport/
```

`multiplayer-core` owns reusable turn-based infrastructure:
- match lookup and lazy creation
- player and spectator seats
- reconnect token behavior
- match revision checks
- command envelope validation
- dispatch into a rules adapter
- generic HTTP/WebSocket health, join, command, event, and snapshot transport

`evanopolis-rules` owns game-specific behavior:
- the 36-space board vocabulary
- player positions
- active player turn state
- the fixed finite Average economy for free play
- trusted paid-room economy profiles
- rules-specific debug logs such as post-command EVA balances
- `request_roll`
- `request_end_turn`
- public static definition shape for clients
- public dynamic snapshot shape for clients

`src/server.ts` composes the Evanopolis app server from the reusable WebSocket
transport plus Evanopolis rules/options/debug hooks. It exposes:
- `GET /health`
- `WS /match`

Session invariant:
- one `client_id` has at most one active WebSocket per match
- a later `join_match` with the same `client_id` takes over the seat
- the older socket receives `session_replaced` and is closed

The reusable core and WebSocket transport should not learn Evanopolis concepts
such as dice, tiles, EVA, properties, rent, cards, or jail.

## Local Setup

From this directory:

```bash
npm install
npm test
```

Useful commands:

```bash
npm run typecheck
npm run build
npm test
npm run test:integration
npm run serve
```

`npm run serve` starts the initial HTTP/WebSocket process on
`127.0.0.1:8788`. Available endpoints:

```text
GET /health
WS /match
```

`GET /health` returns the deployed build identifier used by the wrapper pages:

```json
{"ok":true,"service":"evanopolis-game-server","version":"rmpvmvvq"}
```

Set `PORT` to override the local port.

Free-play joins are enabled by default. Set `EVANOPOLIS_ENABLE_FREE_PLAY=false`
or `0` to reject explicit free-play joins and joins that omit the mode with
`free_play_disabled`. Paid-room joins continue through paid admission.

Paid-room joins require the game server to know the trusted Rooms API and
auth/payment service base URLs:

```bash
EVANOPOLIS_ROOMS_API_URL=http://127.0.0.1:3001 \
EVANOPOLIS_AUTH_API_URL=http://127.0.0.1:3000 \
EVANOPOLIS_MATCH_DATABASE_URL=postgresql://evanopolis:password@127.0.0.1:5432/tabletop_auth \
EVANOPOLIS_SETTLEMENT_API_TOKEN=replace-with-a-private-random-token \
npm run serve
```

When `mode=paid_room`, the server fetches `GET /v0/rooms/:game_id` before
making an admission decision, then calls `POST /payments/admission/check` on
`tabletop-auth`. The match is created only when the auth/payment service confirms
that the authenticated wallet has a verified payment for the room ticket amount.

When `EVANOPOLIS_MATCH_DATABASE_URL` is set, the server persists each accepted
join and gameplay transition to PostgreSQL before broadcasting it. A restarted
server recovers active matches before accepting connections and gives each
current player a full turn timer, regardless of who reconnects. If a gameplay
transition cannot be persisted, it is rolled back and rejected with
`persistence_unavailable`; the server never broadcasts an uncommitted move.

Finished settlement evidence is available to the external payout/audit system
through `GET /v1/settlements/:match_id`. The endpoint requires
`Authorization: Bearer $EVANOPOLIS_SETTLEMENT_API_TOKEN`, never mutates match or
transaction state, and returns `409 settlement_not_final` until the match has a
final authoritative settlement. See
[`docs/architecture/v1-settlement-evidence-api.md`](../../docs/architecture/v1-settlement-evidence-api.md)
for the complete contract.

Consumers discover finished matches through the cursor-paginated
`GET /v1/settlements?after=<cursor>&limit=<1..100>` endpoint before retrieving
each immutable settlement by id. Discovery, final state, and the `game_ended`
journal entry are committed atomically.

The same bearer token authorizes the compact authoritative match journal at
`GET /v1/matches/:match_id/journal`. It is available during and after a match
and records accepted transitions without snapshots, rejected commands, or
browser identifiers. See
[`docs/architecture/v1-match-journal-api.md`](../../docs/architecture/v1-match-journal-api.md).

## Contribution Notes

Keep new behavior covered at the core/rules boundary before adding transport.

Good early tests:
- join and reconnect behavior
- player vs spectator command permissions
- stale revision rejection
- active-player validation
- definition and snapshot fields required by Godot

Test ownership:
- `test/multiplayer-core/`: reusable match/session behavior, preferably with
  fake rules adapters.
- `test/evanopolis-rules/`: Evanopolis-specific board, turn, action,
  definition, and snapshot-contract behavior.
- `test/transport/`: HTTP/WebSocket protocol behavior and broadcast semantics.

Avoid adding wallet, room, payment, property, rent, card, or persistence logic
to the reusable core. Those concerns either belong in the Evanopolis rules
adapter or in a later service boundary.

## Next Steps

The next practical milestones are:

1. Expand the static server debug page as the protocol evolves.
2. Add a Godot `WebSocketPeer` adapter that sends command envelopes, caches
   `match_definition`, and applies `match_snapshot` messages to the
   presentation controller.
