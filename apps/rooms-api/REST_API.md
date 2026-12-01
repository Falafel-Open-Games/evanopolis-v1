# Rooms API REST Contract

The Rooms API owns room metadata for the production paid-entry flow. It does
not own live gameplay, payment verification, or winner/result authority.

## Authentication

`POST /v0/rooms` requires:

```text
Authorization: Bearer <jwt>
```

The token is verified by calling:

```text
AUTH_BASE_URL + AUTH_VERIFY_PATH
```

`AUTH_VERIFY_PATH` defaults to `/whoami`.

Public invite lookup does not require auth.

## `GET /healthz`

Returns process health.

Response:

```json
{
  "ok": true
}
```

## `POST /v0/rooms`

Creates durable room metadata.

Request:

```json
{
  "creator_display_name": "Falafel Host",
  "entry_fee_tier": "average",
  "player_count": 3
}
```

Fields:

- `creator_display_name`: 1 to 32 characters after trimming.
- `entry_fee_tier`: one of `cheap`, `average`, `deluxe`, `custom`.
- `entry_fee_eva`: required with `custom` and not allowed otherwise. A decimal
  string from `"0.01"` to `"1000"` with at most 2 decimals, such as `"2.5"`.
- `player_count`: one of `2`, `3`, `4`, `5`, `6`.
- optional `experimental.turn_duration_seconds`: positive integer.

The server derives:

- `game_id`
- `created_by` from JWT `sub`
- `entry_fee_amount`
- `created_at`
- `expires_at`, exactly 24 hours after creation

Entry fee amounts:

| Tier | Raw Amount | Display |
| --- | ---: | ---: |
| `cheap` | `100000000000000000` | `0.1 EVA` |
| `average` | `500000000000000000` | `0.5 EVA` |
| `deluxe` | `1000000000000000000` | `1 EVA` |
| `custom` | `entry_fee_eva` × 10^18 | `entry_fee_eva` EVA |

A custom room stores only `entry_fee_tier: "custom"` and the derived
`entry_fee_amount`; `entry_fee_eva` is not echoed back.

Success response:

```json
{
  "game_id": "550e8400-e29b-41d4-a716-446655440000",
  "created_by": "0x20752daFA6AbB5AF33b5073Fa2A37cD37B552985",
  "creator_display_name": "Falafel Host",
  "entry_fee_tier": "average",
  "entry_fee_amount": "500000000000000000",
  "player_count": 3,
  "created_at": "2026-09-14T12:00:00.000Z",
  "expires_at": "2026-09-15T12:00:00.000Z"
}
```

Errors:

- `400 bad_request`
- `401 missing_token`
- `401 unauthorized`
- `413 body_too_large`
- `502 auth_service_unavailable`
- `502 invalid_auth_response`

## `GET /v0/rooms/:game_id`

Public invite lookup.

Success response:

```json
{
  "game_id": "550e8400-e29b-41d4-a716-446655440000",
  "creator_display_name": "Falafel Host",
  "creator_referrer_address": "0x20752dafa6abb5af33b5073fa2a37cd37b552985",
  "entry_fee_tier": "average",
  "entry_fee_amount": "500000000000000000",
  "player_count": 3,
  "created_at": "2026-09-14T12:00:00.000Z",
  "expires_at": "2026-09-15T12:00:00.000Z"
}
```

`created_by` is omitted. `creator_referrer_address` deliberately exposes the
creator wallet in normalized form so the wrapper can attribute players who
join through that creator's invitation. Existing on-chain first-referrer
assignments cannot be replaced by this hint.

`expires_at` prevents new paid-seat reservations after that time. It does not
terminate a match that has already started. It is required on every room
record; incompatible persisted records are rejected during loading.

Errors:

- `404 room_not_found`

## Local Dev Logs

Set:

```bash
ROOMS_API_VERBOSE_LOGS=1
```

This prints compact room create/lookup logs while keeping `/healthz` quiet.
Logs never include JWTs.
