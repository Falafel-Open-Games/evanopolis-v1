# V1 Affiliate Attribution and Admission Accounting

Status: **net-game-pool model approved; implementation in progress**  
Observed configuration: Arbitrum Sepolia, 2026-12-01

## Intended Attribution Flow

An affiliate link carries a wallet address in the `referrer` query parameter:

```text
https://play.evanopolis.evervaluecoin.com/?referrer=0x...
```

The wrapper accepts only a nonzero 20-byte Ethereum address. The current valid
affiliate hint is persisted across authentication and room redirects for that
player's payment. Opening a later valid affiliate URL updates the browser hint,
which is necessary for shared browsers and multiple wallets. When the player
pays, the wrapper calls:

```solidity
play(ticketAmount, attributedReferrer, gameId)
```

If the attributed address is the paying wallet, the wrapper sends the zero
address instead. The Solidity contract remains authoritative: the first
nonzero referrer recorded for a player wallet is permanent, and later calls
cannot replace it.

Room invitations use the room creator's authoritative
`creator_referrer_address` as their direct referral hint. The creator's own
payment still uses the affiliate link by which the creator arrived. This forms
the intended multilevel chain `guest -> room creator -> creator affiliate`
without permitting the creator to refer their own payment.

## Deployed Contract Configuration

Public `eth_call` reads against the configured contracts returned:

- PaymentHandler: `0x666711a0e1b300d3ba0e5d9579974ebaf28fecdb`;
- PaymentOnlyGameAdapter: `0x6863896de06241853470205f2df5d6a76f491fe1`;
- MultiLevelReferral: `0x841e0fbf91ce1654e8f7023e9168e83698fa7123`;
- game enabled: `true`;
- house edge: `0` basis points;
- admission referral fee: `200` basis points (`2%`);
- payout target: `0x3e7ce6737b0cf62359ee3dd11bff8065e490e544`;
- referral fallback receiver: the same payout-target address;
- referral levels: `70%`, `12%`, `9%`, `6%`, and `3%` of the referral fee.

`PaymentHandler.processDirectBetFromGame` transfers the full ticket from the
player, sends `2%` to MultiLevelReferral, and sends `98%` to the payout target.
With no valid referrer, MultiLevelReferral credits its fallback receiver.

Before this slice, the wrapper always supplied the zero address, so every
admission referral fee followed the fallback path.

## Approved Accounting Reconciliation

The deployed admission contract removes `2%` before the custody payout target
receives funds. For three `0.1 EVA` tickets:

```text
gross paid                    0.300 EVA
admission referral credited  0.006 EVA
payout target receives       0.294 EVA
```

V1 uses the **net game pool** model. The 2% affiliate commission is an admission
allocation outside the game, and the authoritative paid-match pool is the 98%
actually received by custody. Gameplay balances and final settlement conserve
that net amount. Gross ticket, admission affiliate allocation, and net game
pool are explicit, independently conserved, and cannot be paid twice.

```text
players total due + gameplay referral ledger + burn ledger = net game pool
net game pool + admission affiliate allocation = gross buy-in
```

## Acceptance Evidence

- A valid affiliate URL reaches `play()` with its address.
- Navigation without a new affiliate retains the current hint; a later valid
  affiliate URL replaces only the browser hint, never the contract mapping.
- Every room invitation carries the room creator as its direct referral hint;
  the creator's own upstream attribution remains unchanged.
- Missing, malformed, zero, and self-referrer values cannot assign a referrer.
- A paid transaction emits the supplied hint in `GamePlayed` and the contract's
  authoritative assigned referrer in `GameBetProcessed`.
- Final settlement plus admission allocations equal the gross tickets paid.
- Re-running the post-game consumer cannot duplicate either category.
