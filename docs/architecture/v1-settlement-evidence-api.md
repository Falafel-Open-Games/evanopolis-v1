# V1 Settlement Evidence API

Status: **approved V1 contract**  
Owner: Evanopolis game server  
Consumer: external payout and audit system

## Boundary

Evanopolis records the final facts needed for settlement. It does not sign,
submit, retry, monitor, or confirm payout, referral, or burn transactions. The
consumer must use the returned amounts exactly and must not recompute ranking
or percentages from transient events.

The endpoint is read-only:

```text
GET /v1/settlements/:match_id
Authorization: Bearer <EVANOPOLIS_SETTLEMENT_API_TOKEN>
```

The token is an operator secret shared only with the payout/audit service. It
is unrelated to player JWTs and must never appear in browser code or URLs.

## Settlement discovery

The payout/audit service discovers completed matches incrementally:

```text
GET /v1/settlements?after=<cursor>&limit=<1..100>
Authorization: Bearer <EVANOPOLIS_SETTLEMENT_API_TOKEN>
```

`after` defaults to `0` and `limit` defaults to `100`. Cursors are opaque
decimal strings and must be stored without numeric conversion.

```json
{
  "schema_version": 1,
  "items": [
    {
      "cursor": "184",
      "match_id": "room id",
      "finalized_revision": 273,
      "finalized_at": "2026-12-01T13:42:10.000Z"
    }
  ],
  "next_cursor": "184",
  "has_more": false
}
```

The consumer must durably enqueue every returned `match_id` before storing
`next_cursor`, then fetch the immutable detail endpoint and use
`match_id + evidence_sha256` as its idempotency key. An empty page returns the
input cursor unchanged. `has_more` tells the consumer to request the next page
immediately rather than waiting for its next polling interval.

The discovery row is inserted in the same PostgreSQL transaction as the final
state and `game_ended` journal entry. A match therefore cannot finish
authoritatively without becoming discoverable. V1 does not track whether the
external system has executed a payment; delivery and retry state belong to
that consumer.

## Responses

- `200`: immutable final evidence or a discovery page;
- `400 invalid_pagination`: discovery cursor or limit is invalid;
- `401 unauthorized`: missing or incorrect bearer token;
- `404 match_not_found`: no persisted match with that id;
- `409 settlement_not_final`: the match exists but has not finished;
- `503 settlement_api_unconfigured`: persistence, evidence builder, or token is absent;
- `503 persistence_unavailable`: PostgreSQL could not be read; and
- `500 settlement_evidence_unavailable`: persisted final state violates an invariant.

Successful responses use `Cache-Control: no-store`. Repeating the same query
returns the same evidence and SHA-256 digest.

## Successful response

```json
{
  "evidence_sha256": "64 lowercase hexadecimal characters",
  "evidence": {
    "schema_version": 2,
    "match_id": "room id",
    "ruleset_id": "evanopolis_v1",
    "mode": "paid_room",
    "finalized_revision": 123,
    "reason": "last_player_standing",
    "player_count": 3,
    "ticket_micro": 500000,
    "admitted_buy_in_micro": 1500000,
    "admission_referral_micro": 30000,
    "game_pool_micro": 1470000,
    "randomness": {
      "seed_commitment": "sha256 committed at match start",
      "seed_reveal": "server seed revealed after game end",
      "dice_roll_count": 42,
      "jackpot_draw_count": 7
    },
    "players": [
      {
        "rank": 1,
        "player_id": "player_2",
        "seat_index": 1,
        "wallet_address": "0x...",
        "payment": {
          "tx_hash": "0x...",
          "log_index": 3,
          "block_number": 123456,
          "amount_token_atomic": "500000000000000000",
          "net_amount_token_atomic": "490000000000000000",
          "referral_amount_token_atomic": "10000000000000000",
          "potential_referrer": "0x..."
        },
        "gameplay_balance_micro": 100000,
        "prize_award_micro": 600000,
        "total_due_micro": 700000
      }
    ],
    "allocations": {
      "players_total_due_micro": 1170000,
      "referral_program_micro": 225000,
      "burn_micro": 75000,
      "game_settlement_total_micro": 1470000,
      "admission_referral_micro": 30000,
      "total_external_allocation_micro": 1500000,
      "conservation_delta_micro": 0
    }
  }
}
```

`players` contains every participant in final ranking order. Paid matches bind
each standing to the wallet and exact on-chain admission log stored when that
seat first joined. Free-play evidence uses `null` for wallet and payment.

The admission referral amount was already credited by PaymentHandler and must
not be paid again. `potential_referrer` is the hint supplied to the contract;
the on-chain MultiLevelReferral mapping remains authoritative when a wallet was
previously attributed. The separate gameplay referral ledger remains owed to
the client's external referral program. The external system also owns the
approved gameplay-referral treasury and burn destination addresses.

The raw rules do not define the beneficiaries or distribution policy for the
aggregate gameplay referral ledger, and do not state that it shares recipients
with the admission-time 2% affiliate allocation. Evanopolis proves only the
reserved amount. Destination and beneficiary policy are external client-owned
configuration and cannot change the immutable match evidence.

## Invariants

- evidence exists only when the authoritative phase is `finished` and the
  immutable final settlement exists;
- `finalized_revision` is the persisted `game_ended` event revision, so later
  non-gameplay presence changes cannot alter the evidence digest;
- every paid standing has exactly one admitted wallet and payment log;
- reconnecting with different admission evidence is rejected;
- ranking order and per-player amounts come directly from final settlement;
- all numeric EVA accounting uses integer micro-EVA;
- `players_total_due_micro + referral_program_micro + burn_micro` equals the
  verified net game pool;
- that game settlement plus `admission_referral_micro` equals the complete
  gross admitted buy-in; and
- `conservation_delta_micro` must be zero or evidence generation fails closed.

The evidence hash is SHA-256 over the exact JSON serialization of the
`evidence` object, excluding the hash field itself.

## Reference consumer

The repository includes a versioned, dependency-free
[settlement consumer reference](../../examples/settlement-consumer/README.md).
It demonstrates durable cursor handling, evidence and admission reconciliation,
per-transfer idempotency, safe dry-run output, and delegation to a replaceable
custody executor. It contains no signing key and is not itself a wallet.

## Persistence compatibility

The authoritative persisted-match format is version `6`. It includes paid-seat
admission evidence. Evanopolis was not launched before this format, so V1 does
not hydrate or accept older persisted matches.
