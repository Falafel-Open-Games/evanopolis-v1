# Evanopolis V1 Web Wrapper

This is the static browser shell for client-facing WIP reviews.

## Purpose

The wrapper is intentionally simple for now:

- serve from GitHub Pages or any static file host
- provide a stable URL for design review
- embed the offline Godot Web export when available
- keep launch configuration in the HTML shell instead of turning Godot into a
  lobby UI

## Local Preview

From the repo root:

```bash
just serve-web-wrapper
```

Then open:

```text
http://127.0.0.1:4173/apps/web-wrapper/
```

The server protocol debug page is available at:

```text
http://127.0.0.1:4173/apps/web-wrapper/server-debug.html
```

The server-connected Godot client page is available at:

```text
http://127.0.0.1:4173/apps/web-wrapper/server-client.html
```

The production-shaped room entry flow is available at:

```text
http://127.0.0.1:4173/apps/web-wrapper/room-entry.html
```

The player-facing free-play flow is available separately at:

```text
http://127.0.0.1:4173/apps/web-wrapper/free-entry.html
```

The free entry page lets a host choose the room size, create a shareable
invitation, and enter the game without exposing server configuration. An
invitation supplies `match_id` and `player_count`; invited players see only the
room summary and the action to enter. Both paths launch `free-client.html`, a
minimal game-only shell. Free rooms currently use the `average` economy profile:
the nominal tier is `0.5 EVA`, while the playable starting balance is its
`0.4 EVA` player allocation. The developer-oriented controls and diagnostics
remain on `server-client.html`.

Production entry architecture and handoff notes live in
[`../../docs/architecture/production_entry_flow.md`](../../docs/architecture/production_entry_flow.md).

It uses browser wallet login through `tabletop-auth`, then calls the Rooms API
with the issued JWT to create room metadata and resolve invite links before
launching the existing server-connected client. For local browser testing, run
the auth API from `../tabletop-auth` with `ALLOWED_ORIGINS` including this
wrapper origin:

```bash
ALLOWED_ORIGINS=http://127.0.0.1:4173,http://localhost:4173 just dev
```

If you run `just dev-server` instead, start that repo's Redis and Postgres
services first.

Run the Rooms API with:

```bash
just rooms-api-serve
```

Opening a room-entry URL with `game_id=...` switches the page into invite mode:
the wrapper looks up public room metadata and shows a join path that currently
opens a manual payment verification step.

The payment panel can check wallet balance/allowance, request EVA approval,
submit the room ticket payment through `PaymentOnlyGameAdapter.play(...)`, and
verify or recover the resulting transaction through `tabletop-auth`:

```text
POST /payments/verify
POST /payments/recover
```

Before opening the wallet for allowance approval or a new paid transaction, the
wrapper reserves an indexed room seat through `POST /payments/reservations`.
The returned `reservationId` is saved with the transaction draft and sent to
both verification and recovery, so a full room is rejected before wallet state
changes and interrupted verification can resume safely. An authenticated,
anonymized roster supplies the authoritative reserved/paid lobby occupancy.

The wrapper stores the payment transaction hash locally per wallet and room so a
reload can resume the in-progress verification attempt. If the local hash is
missing, `Recover Payment` asks the auth service to scan recent matching
payments for the connected wallet, room, and ticket amount.

After payment verification or recovery succeeds, the room entry page enables
`Enter game`. That button stores a paid-room launch payload in browser
session storage and navigates to the player-facing `paid-client.html` shell with
`mode=paid_room` plus a `paid_launch_key`. The paid shell contains only the game
iframe, loading feedback, and wallet-session recovery. Development launch
controls and diagnostics remain on `server-client.html`.

The static wrapper vendors `ethers` for browser ABI encoding and Keccak hashing.
See [`vendor/README.md`](vendor/README.md) for version, license, checksum, and
update policy.

### Browser Wallet Notes

Chrome with MetaMask is the simplest local path for `http://localhost:4173`.

Brave Wallet is stricter about localhost SIWE origins and may reject the login
request with a domain/security warning. For Brave Wallet validation, use the
Cloudflared tunnel flow documented in
`../tabletop-auth/docs/tunnels.md`, and include the tunneled wrapper origin in
`ALLOWED_ORIGINS` for the auth service.

Use the page's `New Match` button to generate a fresh `match_id`, update the
browser URL, and reload the Godot iframe into a new match while keeping the same
client id.

Use `New Client` to open another tab with the same `match_id` and a new
`client_id`. This is the fastest local/manual path for filling a 3-player match
from one browser.

Run the game server separately and connect the page to:

```text
ws://127.0.0.1:8788/match
```

## Public runtime configuration

Set `globalThis.EvanopolisConfig` in the served `runtime-config.js` with
`roomsApiUrl`, `authApiUrl`, and `gameServerUrl` (including the WebSocket path).
Paid-room invitations use the configuration served by the wrapper. Older
invites still identify the room, and their endpoint and chain parameters are
ignored. Local development keeps the localhost endpoint defaults.

For on-chain payments, configure the `payment` object with `chainId`,
`tokenAddress`, `handlerAddress`, and `adapterAddress`. Use the matching chain
and adapter in tabletop-auth. Arbitrum Sepolia is supported when explicitly
configured. Never put private keys or RPC credentials in this public file.

The AWS deployment scripts generate the file from `ROOMS_DOMAIN`,
`AUTH_DOMAIN`, `GAME_DOMAIN`, `CHAIN_ID`, `PAYMENT_TOKEN_ADDRESS`,
`PAYMENT_HANDLER_ADDRESS`, and `PAYMENT_ADAPTER_ADDRESS`.

## GitHub Pages

The GitHub Actions Pages workflow publishes this directory as the site root.
After the workflow deploys, the review URL is:

```text
https://falafel-open-games.github.io/evanopolis-v1/
```

## Godot Export Slot

When the Godot Web export exists, place it at:

```text
apps/web-wrapper/game/index.html
```

The wrapper iframe points there by default. Until that file exists, each page
shows a static review placeholder instead.

Prefer the repo command when refreshing the local export:

```bash
just godot-web-export
```

The command runs Godot's Web export into `apps/web-wrapper/game/`. Manual
exports from the Godot editor should target the same `game/index.html` path.

The Godot export uses `res://game/bootstrap-main.tscn` as its main scene. The
same export can launch either:

- `scene=review`
- `scene=server-client`

The server-connected Godot page passes launch config through query params to
the exported Godot iframe:

```text
game/index.html?scene=server-client&server_url=...&match_id=demo&client_id=browser-a&language=en
```

Godot consumes that config and owns only the game-client behavior: connecting,
joining, rendering server state, and sending gameplay intents.

Paid-room handoff URLs target `paid-client.html` and add `mode=paid_room` and
`paid_launch_key=...`. The key points to a session-storage launch payload
prepared by `room-entry.html`; it is not a production admission decision by
itself.

For local reproducibility, the wrapper can pass `random_seed` through to Godot
and the game server. The server accepts client-provided seeds only when started
with `EVANOPOLIS_ALLOW_CLIENT_RANDOM_SEED=1` or `true`.

The wrapper also listens for a small `evanopolis-godot-launch` diagnostic
message from the iframe. This is only instrumentation: it shows whether the
Godot bootstrap could read the iframe URL, query string, and selected scene.
