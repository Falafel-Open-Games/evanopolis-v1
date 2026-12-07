# Evanopolis V1 Operator Handoff

The immutable release manifest identifies the exact web bundle and service
images for V1. The [RC5 checklist](https://github.com/Falafel-Open-Games/evanopolis-v1/issues/63)
records implementation and verification. The
[RC4 delivery dashboard](v1-delivery-dashboard.md) remains a historical record.

For the canonical component, trust-boundary, and request-flow diagrams, see
[`../architecture/architecture-overview.md`](../architecture/architecture-overview.md).

For a direct, AWS Console-based installation tutorial, use
[`../deployment/live-server-setup.md`](../deployment/live-server-setup.md).

## RC5 release notes

RC5 (`v1.0.0-rc.5`) is the final planned release candidate for the contracted
Evanopolis V1 delivery. The receiving team owns ongoing integration, deployment, operation,
and development. The release evidence covers the V1 changes below. Mainnet
readiness and production acceptance remain outside this delivery.

- **RC5-01 — Deterministic randomness.** Dice, initial card shuffles and
  jackpot draws use domain-separated HMAC-SHA256 with the complete 256-bit
  server seed. The SHA-256 commitment and end-of-match reveal remain
  available for replay. [Evanopolis #69](https://github.com/Falafel-Open-Games/evanopolis-v1/pull/69)
- **RC5-02 — Restart recovery.** With PostgreSQL persistence configured, the
  Game Server recovers active matches before accepting connections. The
  current player receives a full 90-second turn even if everyone is offline.
  Ordinary player reconnects preserve the running deadline.
  [Evanopolis #70](https://github.com/Falafel-Open-Games/evanopolis-v1/pull/70)
- **RC5-03 — Payment verification.** RPC outages return HTTP 503 and missing
  payments return HTTP 422. Verified payment recording and paid-seat
  confirmation commit in one PostgreSQL transaction. An expired reservation
  can be recovered with a confirmed payment while its original seat remains
  available. [Tabletop-auth #18](https://github.com/Falafel-Open-Games/tabletop-auth/pull/18),
  [Evanopolis #67](https://github.com/Falafel-Open-Games/evanopolis-v1/pull/67)
- **RC5-04 — Free play.** Set `EVANOPOLIS_ENABLE_FREE_PLAY=false` or `0` to
  reject explicit free-play joins and joins that omit the mode. Free play is
  enabled by default. Paid-room admission uses the existing payment checks.
  [Evanopolis #64](https://github.com/Falafel-Open-Games/evanopolis-v1/pull/64)
- **RC5-05 — Browser configuration.** A public `runtime-config.js` supplies the
  deployed service URLs, payment chain and contract addresses. Local endpoint
  defaults remain available. Arbitrum Sepolia can be configured explicitly
  for testing. [Evanopolis #65](https://github.com/Falafel-Open-Games/evanopolis-v1/pull/65)
- **RC5-09 — Browser tab recovery.** Returning to an inactive tab requests a
  fresh authoritative snapshot. Live presentation resumes after the matching
  response. Recent eligible events remain available in the event history
  without replaying their animations and notifications.
  [Evanopolis #66](https://github.com/Falafel-Open-Games/evanopolis-v1/pull/66),
  [Evanopolis #68](https://github.com/Falafel-Open-Games/evanopolis-v1/pull/68)

**Compatibility and limitations.** RC5 persists match state in format 8.
Matches started under RC4 or earlier must finish on their original version or
start as new matches on RC5. A suspended browser can still lose its socket
connection, and the game server continues to run turns while clients are
offline. Settlement execution and on-chain payout reconciliation belong to the
receiving team.

Use the GitHub release's `release-manifest.yaml` and `SHA256SUMS` to identify
the released artifacts. The `tabletop-auth` image is pinned separately in the
manifest and is available to authorized recipients through the private registry.
Implementation and staging verification are recorded in
[issue #63](https://github.com/Falafel-Open-Games/evanopolis-v1/issues/63).

## Deployable Artifacts

| Artifact | Source | Build or published location | Runtime |
| --- | --- | --- | --- |
| Game server | this repository | `deploy/docker/game-server/Dockerfile`; `ghcr.io/falafel-open-games/evanopolis-v1-game-server:sha-<commit>` | Node.js container, HTTP and WebSocket |
| Rooms API | this repository | `deploy/docker/rooms-api/Dockerfile`; `ghcr.io/falafel-open-games/evanopolis-v1-rooms-api:sha-<commit>` | Node.js container, HTTP |
| Web client | this repository | GitHub Pages build from `.github/workflows/pages.yml`; versioned archive from `.github/workflows/web-release.yml` | Static HTTPS host |
| Auth and payment API | sibling private `tabletop-auth` repository | its `Dockerfile` or an image pinned to its own source revision | Node.js container, HTTP |
| Auth payment records | external service | PostgreSQL 16-compatible database | Durable storage |
| Auth nonces and locks | external service | Redis 7-compatible service | Ephemeral coordination |
| Rooms metadata | Rooms API volume | file selected by `ROOMS_DATA_FILE` | Durable single-writer volume |

The two GHCR workflows publish both `latest` and immutable
`sha-<40-character-git-commit>` tags. A release must use the `sha-...` tag and
record the resolved image digest. `latest` is not a release identifier.
Both workflows include `BUILD_VERSION` in their `main` path filters so the
post-integration review-version sync produces both images for one candidate
revision.

Pushing an approved `v*` tag builds the web client from that exact revision and
creates a draft GitHub prerelease containing the versioned web archive,
settlement-consumer archive, standalone deployment verifier,
`web-release-manifest.json`, `release-manifest.yaml`, and `SHA256SUMS`. The
release manifest resolves the Game Server and Rooms API digests for the tagged
source revision and pins the separately versioned private `tabletop-auth`
image. A human must inspect the assets
and verification evidence before publishing the draft. GitHub Pages remains
the hosted demo/reference deployment; the release archive is the portable
handoff artifact.

For a local candidate build, export and package with:

```bash
just godot-web-export
just package-web-release v1.0.0-rc.1 <full-40-character-commit> dist
```

The archive excludes wrapper tests and repository-only README files. Extract
it into the document root of a static HTTPS host and serve `index.html`.

## Service Topology

```mermaid
flowchart LR
  player[Player browser<br/>and wallet]
  web[Static web client]
  rooms[Rooms API]
  game[Game server]
  auth[tabletop-auth]
  postgres[(PostgreSQL<br/>payment records)]
  redis[(Redis<br/>nonces and locks)]
  rpc[EVM JSON-RPC]
  contracts[Payment contracts]

  player -->|HTTPS| web
  player -->|HTTPS| rooms
  player -->|HTTPS| auth
  player -->|WSS /match| game
  rooms -->|HTTPS /whoami| auth
  game -->|HTTPS room lookup| rooms
  game -->|HTTPS admission check| auth
  auth --> postgres
  auth --> redis
  auth -->|HTTPS| rpc
  player -->|wallet transactions| contracts
  contracts -->|receipts and logs| rpc
```

Public routing must preserve HTTPS for all HTTP services and WebSocket upgrade
headers for the game server `/match` endpoint. The browser origin must be
allowed by both the Rooms API and `tabletop-auth` CORS configuration.

## Configuration

Use the checked-in, secret-free templates:

- `deploy/env/game-server.env.example`
- `deploy/env/rooms-api.env.example`
- `deploy/env/tabletop-auth.env.example`

The `tabletop-auth` template is a handoff inventory, not its source of truth.
Reconcile it with the pinned auth revision's `.env.example` before deployment.
Keep private keys, database credentials, Redis credentials, RPC credentials,
and deployment tokens in the target platform's secret manager.

The static web bundle reads its public configuration from `runtime-config.js`.
Set `roomsApiUrl`, `authApiUrl`, and `gameServerUrl` to the deployed endpoints.
Set `payment.chainId`, `payment.tokenAddress`, `payment.handlerAddress`, and
`payment.adapterAddress` to the chosen chain and its contracts. Tabletop-auth
must use the same chain and adapter. The AWS scripts populate the file from
`ROOMS_DOMAIN`, `AUTH_DOMAIN`, `GAME_DOMAIN`, `CHAIN_ID`, and the
`PAYMENT_TOKEN_ADDRESS`, `PAYMENT_HANDLER_ADDRESS`, and
`PAYMENT_ADAPTER_ADDRESS` variables. The file contains public values only.

The Game Server uses `EVANOPOLIS_ROOMS_API_URL` and
`EVANOPOLIS_AUTH_API_URL` for paid admission. Set
`EVANOPOLIS_MATCH_DATABASE_URL` for durable game state and restart recovery.
Set `EVANOPOLIS_ENABLE_FREE_PLAY` to `false` or `0` to disable free play.

## Startup Order

1. Provision PostgreSQL and Redis for `tabletop-auth`.
2. Configure and start `tabletop-auth`; verify `GET /health`.
3. Provision the Rooms API data volume, configure the auth URL, and start the
   Rooms API; verify `GET /healthz`.
4. Configure the game server with the Rooms API and auth URLs and start exactly
   one replica; verify `GET /health` and its expected build version.
5. Publish the static web bundle with the final public service routing.
6. Validate CORS, wallet sign-in, room creation, invitation lookup, payment,
   admission, WebSocket upgrade, refresh, and reconnect.

## Health and Diagnostics

| Component | Check | Expected evidence |
| --- | --- | --- |
| `tabletop-auth` | `GET /health` | HTTP 200 |
| Rooms API | `GET /healthz` | HTTP 200 with `{"ok":true}` |
| Game server | `GET /health` | HTTP 200 with `ok`, service name, and candidate build version |
| Game WebSocket | upgrade `/match` | Successful WebSocket connection followed by protocol join |
| Web client | load entry URL | HTML, scripts, Godot `.wasm` and `.pck` load without browser errors |

Repository smoke commands:

```bash
just rooms-api-smoke https://<rooms-api-host>
just game-server-smoke https://<game-server-host>
curl -fsS https://<auth-host>/health
```

For one machine-readable release check, use Node.js 24 or newer:

```bash
just verify-release-deployment \
  https://<web-host> \
  https://<auth-host> \
  https://<rooms-api-host> \
  https://<game-server-host> \
  <expected-build-version> \
  release-deployment-evidence.json
```

This checks all three HTTP health endpoints, the exact game-server build,
wrapper build label, JavaScript, WebAssembly and versioned Godot pack, and a
real WebSocket protocol request. Preserve the resulting JSON beside the
release manifest. It contains endpoints and results but no secrets.

Inspect service logs for configuration errors, upstream auth failures, room
lookup failures, payment verification failures, and rejected admissions. Never
log or paste full JWTs, wallet signatures, private keys, database URLs, Redis
URLs, or RPC URLs containing credentials into the handoff record.

## Persistence and Backup

- The game server persists accepted joins and gameplay transitions in
  PostgreSQL when `EVANOPOLIS_MATCH_DATABASE_URL` is configured. It recovers
  active matches of the current format on startup and starts their new turn
  deadlines without a client connection. Use one Game Server replica because
  command serialization is in-process.
- Configure `EVANOPOLIS_SETTLEMENT_API_TOKEN` as a separate random secret and
  disclose it only to the external payout/audit service. Rotate it by updating
  both systems; it is not a player JWT and must never be embedded in the web
  client. Settlement queries use `GET /v1/settlements/:match_id` and compact
  journal queries use `GET /v1/matches/:match_id/journal` over HTTPS. External
  payout services poll `GET /v1/settlements?after=<cursor>&limit=<1..100>` and
  persist the returned cursor only after durably enqueuing every item.
  The versioned [reference consumer](../../examples/settlement-consumer/README.md)
  demonstrates this flow, validates the immutable evidence and admission
  funding, and emits idempotent instructions for the client's custody executor.
- Rooms metadata is a JSON file written atomically by one Rooms API process.
  Mount durable storage at the configured file location, run one writer, and
  snapshot the volume before upgrades. There is no built-in retention or
  restore command.
- `tabletop-auth` stores durable payment verification state in PostgreSQL.
  The target operator owns database backups, restore testing, and retention.
- Redis holds nonces and short-lived coordination state. Loss invalidates
  pending sign-ins but must not replace PostgreSQL backups.

Before an upgrade, stop room creation and take consistent backups from the
quickstart directory:

```bash
docker compose exec -T postgres pg_dump -U evanopolis -d tabletop_auth -Fc \
  > tabletop-auth-and-matches.dump
docker run --rm -v quickstart_rooms-data:/source:ro -v "$PWD":/backup \
  alpine tar -czf /backup/rooms-data.tar.gz -C /source .
cp .env release-manifest.yaml SHA256SUMS /secure/operator-backup/
```

The exact Compose project name controls the volume prefix; confirm it with
`docker volume ls` before copying the command. Test restoration in a separate
environment: restore PostgreSQL with `pg_restore --clean --if-exists`, restore
the Rooms volume while its service is stopped, start one game-server replica,
and run the complete deployment verifier. Never overwrite production data as
a restore test.

## Upgrade and Rollback

1. Record the running release manifest and back up Rooms API and auth data.
2. Pull images by digest and stage the new static web archive.
3. Upgrade in startup order: auth, Rooms API, game server, then web client.
4. Run health checks after every service and stop on the first failure.
5. Run the paid two-player smoke path before declaring the upgrade complete.
6. To roll back, restore the previous image digests and web archive. Restore
   data only when a reviewed schema or data migration requires it; the current
   Evanopolis services do not provide automated migrations.

A same-version restart temporarily disconnects clients while the server
recovers active matches from PostgreSQL. A fresh deadline starts during
recovery, and reconnecting clients receive the current state. Cross-version
resume and rollback of active matches are outside the V1 persistence contract.

The AWS quickstart requires `ROOMS_IMAGE` and `GAME_IMAGE` in `tag@digest`
form plus the matching `EVANOPOLIS_BUILD_VERSION`; it has no old-image or
`latest` fallback. Run `start.sh <release-web-archive.tar.gz>` for the initial
installation. Continuous preview deployment resolves and stores image digests
after pulling the source-revision tags and retains five web backups for a fast
application rollback.

## First-Deployment Checklist

- [ ] Choose public hostnames and the TLS termination owner.
- [ ] Confirm the target can pull the three pinned container images.
- [ ] Record exact source revisions, image digests, web archive checksum, and
      build identifier in `release-manifest.template.yaml`.
- [ ] Provision PostgreSQL, Redis, and a Rooms API persistent volume.
- [ ] Store secrets in the platform secret manager and inject non-secret
      configuration from the reviewed environment contract.
- [ ] Add the exact web origin to Rooms API and auth CORS configuration.
- [ ] Confirm outbound HTTPS access to the configured EVM RPC endpoint.
- [ ] Confirm reverse-proxy WebSocket upgrade support for `/match`.
- [ ] Start services in the documented order and record health results.
- [ ] Exercise room create, invite lookup, two-wallet sign-in, allowance,
      payment, verification, join, refresh, and expired-session reconnect.
- [ ] Record failures, owners, and next actions; do not mark the environment
      accepted while a required path remains untested.

## External Decisions and Ownership

The client/operator must still choose the final hostnames, infrastructure,
registry access, secret manager, backup policy, supported browsers/wallets,
blockchain/RPC configuration, and whether the first environment uses the
existing blockchain ticket path, a client prepaid-credit integration, or both.
DNS, TLS, credentials, and client infrastructure are not delivered by this
repository.

### External referral contract observation

The December 1, 2026 paid AWS acceptance used the client-provided
`MultiLevelReferral` contract at
`0x841e0fbf91ce1654e8f7023e9168e83698fa7123`. Evanopolis correctly supplied
the intended direct referrers, and the payment receipts conserved each
`0.1 EVA` admission as `0.002 EVA` sent to that contract plus `0.098 EVA`
sent to custody. This admission-time referral is already funded on-chain and
must not be paid again by the settlement consumer.

The deployed contract keeps affiliate proceeds in its public
`pendingRewards(address)` ledger. It does not transfer EVA directly to an
affiliate during admission, so MetaMask activity and the wallet's spendable
balance do not change at that time. The affiliate wallet must call
`withdrawRewards()` to transfer its complete pending balance. Providing an
affiliate balance or withdrawal interface belongs to the client contract
experience and is not implemented by Evanopolis.

The acceptance wallets exposed a contract-level cycle:

```text
0x20752daFA6AbB5AF33b5073Fa2A37cD37B552985
  -> 0x4F4f356399805566AEBBFf951A1B8F6F6b73EA58
  -> 0x20752daFA6AbB5AF33b5073Fa2A37cD37B552985
```

`MultiLevelReferral._maybeAssignReferrer` rejects direct self-referral but does
not reject a potential referrer whose existing ancestry reaches the player.
The five-level reward traversal therefore revisits wallets in a cycle and
allocates multiple levels to the same participants. At the observation time,
the public pending balances were `0.12942 EVA` and `0.28758 EVA` respectively;
these totals include earlier test traffic and are recorded only as diagnostic
evidence.

The client contract team should reject an assignment when walking the proposed
referrer's ancestry reaches the player, and should define a migration or new
deployment for already-cyclic immutable mappings. The relevant contract source
copy is maintained in the sibling `tabletop-auth` repository at
`docs/appendices/contracts/MultiLevelReferral.sol`. Contract modification,
migration, affiliate withdrawal UX, and custody of affiliate wallets are
outside this repository's delivery scope. This observation does not change
the Evanopolis settlement totals: the game consumes only the verified 98%
net pool and records the 2% admission allocation separately as evidence.

### Gameplay referral allocation ownership

The raw game specification reserves `30%` of each bank-directed gameplay
purchase for “Referidos”, but it does not identify the recipients, define a
per-player or multilevel allocation, or state that they must be the same
affiliates credited by the admission-time 2% contract flow. Evanopolis therefore
does not infer that relationship.

The authoritative settlement proves the exact aggregate
`referral_program_micro` amount was removed from playable circulation, reserved,
and conserved. Selecting its treasury, beneficiaries, allocation policy, and
transfer mechanism belongs to the client's external referral and custody
systems. The reference consumer accepts a client-configured destination only
to demonstrate integration mechanics; that setting is not a gameplay rule or
an Evanopolis recommendation. The admission-time 2% remains a distinct,
already-funded allocation and must never be paid again from this 30% ledger.

If the client later chooses per-affiliate distribution instead of a treasury,
its payout system must define and retain the necessary attribution records.
The aggregate V1 settlement amount alone intentionally does not prescribe how
to divide it.

The project-hosted AWS Preview and GitHub Pages environments are used for
staging and review. Issue #63 records the RC5 verification. Deployment and
acceptance in the receiving team's environment remain with that team.
