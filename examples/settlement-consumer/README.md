# Settlement Consumer Reference

This versioned example shows how the client's custody system can discover and
validate completed paid matches without giving Evanopolis access to a signing
key. It is deliberately a reference integration, not a production wallet or a
blockchain executor.

The consumer:

1. polls the cursor-based settlement discovery API;
2. stores each immutable settlement before advancing its durable cursor;
3. verifies the evidence SHA-256, paid admission receipts, and every monetary
   conservation invariant;
4. uses `match_id + evidence_sha256` as the settlement idempotency key;
5. builds exact player, gameplay-referral, and burn transfer instructions; and
6. submits those instructions to a replaceable idempotent executor.

The admission-time 2% referral is reconciled but **never emitted as a transfer**.
`PaymentHandler` already funded it on-chain when each ticket was admitted.

The separate 30% gameplay referral ledger comes from bank-directed purchases.
The raw rules do not identify its beneficiaries or say that they are the same
affiliates as the admission-time 2%. This example accepts one client-selected
destination to demonstrate an integration payload; it does not prescribe that
treasury, allocation policy, or eventual recipients. A client choosing
per-affiliate distribution must replace this single-destination adapter with
its own attribution-aware executor.

## Safe dry run

Node.js 24 or newer is required. No dependency installation is necessary.

```bash
cd examples/settlement-consumer
EVANOPOLIS_SETTLEMENT_API_URL=https://game.example.com \
EVANOPOLIS_SETTLEMENT_API_TOKEN=operator-secret \
SETTLEMENT_GAMEPLAY_REFERRAL_ADDRESS=0x1111111111111111111111111111111111111111 \
SETTLEMENT_BURN_ADDRESS=0x2222222222222222222222222222222222222222 \
npm start
```

Dry-run is the default. It prints the proposed instructions and leaves them
pending, so repeating the command is safe and visible. The local state defaults
to `settlement-consumer-state.json`; keep it on durable private storage or
select a path with `SETTLEMENT_STATE_PATH`.

`SETTLEMENT_GAMEPLAY_REFERRAL_ADDRESS` and `SETTLEMENT_BURN_ADDRESS` are
client-owned external policy. They are not derived from match evidence and
must be reviewed by the operator before disabling dry-run.

## Connect the client's custody executor

Set all of the following only after reviewing the dry-run output:

```text
SETTLEMENT_DRY_RUN=false
SETTLEMENT_EXECUTOR_URL=https://custody.internal.example/evanopolis/transfers
SETTLEMENT_EXECUTOR_TOKEN=<secret shared with that internal service>
```

The reference sends one JSON instruction per transfer with the same value in
the `Idempotency-Key` header. The executor must persist that key before signing
or submitting a transaction and return success for subsequent retries of the
same key. This closes the crash window between an external submission and the
consumer's local acknowledgement.

The replaceable executor owns nonce management, gas policy, signing, receipt
confirmation, reorg handling, and transaction replacement. Never put a private
key in this example's environment or state file.

## Retry and operating model

- Run the command from a scheduler. It performs one poll and exits.
- A failed API request, validation, or executor response exits nonzero and does
  not acknowledge the affected instruction.
- Discovery items are durably enqueued before the cursor advances.
- Successful executor calls are recorded after every instruction.
- The executor's idempotency contract makes retry safe if the process stops
  after submission but before the local state write.
- Back up the state file and restrict it to the service account.

Run the focused tests with `npm test`. The authoritative endpoint and schema
remain documented in
[`docs/architecture/v1-settlement-evidence-api.md`](../../docs/architecture/v1-settlement-evidence-api.md).
