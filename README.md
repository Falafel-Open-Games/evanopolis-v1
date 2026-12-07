# Evanopolis V1

Evanopolis V1 is a Godot board-game client plus a new TypeScript
server-authoritative match loop.

## V1 release and handoff

RC5 is the final planned release candidate for the contracted V1 delivery.
See the [RC5 release notes and handoff](docs/delivery/operator-handoff.md#rc5-release-notes)
for software behavior, configuration and compatibility, and
[issue #63](https://github.com/Falafel-Open-Games/evanopolis-v1/issues/63) for
implementation and verification.

## Apps

- `godot/`: Godot client, board presentation, dice, pawns, and visual review
  scenes.
- `apps/web-wrapper/`: static browser shell for client-facing WIP reviews.
- `apps/game-server/`: TypeScript match server core, currently focused on
  reusable turn-based multiplayer infrastructure and the first Evanopolis rules
  adapter.
- `apps/rooms-api/`: TypeScript room metadata service for production room
  creation and invite lookup.

## Server Development

The game server starts as a tested core library before WebSocket transport is
added.

```bash
just game-server-install
just game-server-test
just game-server-serve
```

For local paid-room testing, copy `.env.example` to `.env` or keep the checked-in
local defaults on this machine. `just game-server-serve` loads `.env`
automatically when present.

Equivalent commands from `apps/game-server/`:

```bash
npm install
npm test
npm run serve
```

The server debug page is available from the static wrapper:

```text
http://127.0.0.1:4173/apps/web-wrapper/server-debug.html
```

After GitHub Pages publishes `apps/web-wrapper/` as the site root, the online
debug page is:

```text
https://falafel-open-games.github.io/evanopolis-v1/server-debug.html
```

Use it with the local server URL:

```text
ws://127.0.0.1:8788/match
```

For a remotely hosted wrapper, supply `server_url` or configure
`gameServerUrl` in the public `runtime-config.js`.

Architecture notes:
- [`docs/architecture/production_entry_flow.md`](docs/architecture/production_entry_flow.md)
- [`docs/architecture/architecture-overview.md`](docs/architecture/architecture-overview.md)
- [`docs/architecture/minimal_multiplayer_core.md`](docs/architecture/minimal_multiplayer_core.md)
- [`docs/architecture/game_server_protocol.md`](docs/architecture/game_server_protocol.md)
- [`docs/architecture/free_play_match_server.md`](docs/architecture/free_play_match_server.md)
- [`docs/architecture/production_entry_flow_inventory.md`](docs/architecture/production_entry_flow_inventory.md)
- [`docs/architecture/gameplay_client_architecture.md`](docs/architecture/gameplay_client_architecture.md)
- [`docs/architecture/suerte_destino_card_plan.md`](docs/architecture/suerte_destino_card_plan.md)
- [`docs/spec/evanopolis_v1_schema.md`](docs/spec/evanopolis_v1_schema.md)
- [`docs/backlog/game_server_backlog.md`](docs/backlog/game_server_backlog.md)
- [`docs/devlog.md`](docs/devlog.md)

Asset credits and licenses: [`docs/CREDITS.md`](docs/CREDITS.md)

Deployment references:

- [V1 operator handoff](docs/delivery/operator-handoff.md)
- [Release manifest template](docs/delivery/release-manifest.template.yaml)
- [RC4 delivery dashboard](docs/delivery/v1-delivery-dashboard.md) (historical)
- [AWS Preview workflow](docs/deployment/aws-continuous-preview.md)

The Game Server and Rooms API workflows publish commit-tagged images. The
AWS Preview workflow deploys matching server images and the web bundle from
`main`.

## Rooms API Development

The Rooms API is the first production-entry service restored from the previous
pay-to-play architecture. It owns room definitions for create-room and invite
lookup flows; it does not own live gameplay state.

```bash
just rooms-api-install
just rooms-api-test
```

Run it locally against a sibling or deployed auth service:

```bash
just rooms-api-serve
```

Useful endpoints:

```text
GET  /healthz
POST /v0/rooms
GET  /v0/rooms/:game_id
```

REST contract:
- [`apps/rooms-api/REST_API.md`](apps/rooms-api/REST_API.md)

## Godot Development

Open the project in `godot/`.

The visual review scene remains `res://game/game-main.tscn`. The first
server-connected client slice lives next to it at
`res://game/server-client-main.tscn`.

The Web export starts from `res://game/bootstrap-main.tscn`, which lets the
HTML shell choose `scene=review` or `scene=server-client` without duplicating
the Godot export.

Run a headless script check for the server-connected scene with:

```bash
just godot-server-client-check
```

## Web Wrapper Preview

Detailed local wrapper instructions live in
[`apps/web-wrapper/README.md`](apps/web-wrapper/README.md).

```bash
just serve-web-wrapper
```

Then open:

```text
http://127.0.0.1:4173/apps/web-wrapper/
```

The server-connected Godot page is:

```text
http://127.0.0.1:4173/apps/web-wrapper/server-client.html
```

The production-shaped room entry skeleton is:

```text
http://127.0.0.1:4173/apps/web-wrapper/room-entry.html
```

It expects `../tabletop-auth` to provide wallet SIWE/JWT auth at
`http://127.0.0.1:3000` and `apps/rooms-api` to provide room metadata at
`http://127.0.0.1:3001`.
