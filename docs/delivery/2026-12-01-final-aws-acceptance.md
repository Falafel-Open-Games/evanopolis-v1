# December 1 Final AWS Acceptance

Status: **accepted**  
Build: `lsrqwtys`  
Match: `c1fe6b6e-2dba-44ba-a335-c06f6c4403b8`  
Mode: paid, two players, `0.1 EVA` per seat

## Production Entry and Affiliate Evidence

- Two real wallets paid and entered the same AWS-hosted match.
- The creator arrived with wallet A as the affiliate hint; the generated
  invitation carried the creator, wallet B, as the guest's direct hint.
- Both transactions succeeded with `0.1 EVA` gross, `0.002 EVA` sent to the
  external referral contract, and `0.098 EVA` admitted to the game pool.
- The final evidence recorded the two wallets, transaction hashes, on-chain
  log positions, submitted referrers, gross amounts, and net amounts.
- The external referral contract's cyclic-mapping limitation and withdrawal
  model are recorded in [the operator handoff](operator-handoff.md).

## Match Acceptance

The completed match validated:

- pre-roll auto-roll and automatic turn advancement on timeout;
- timeout after a purchase and timeout resolution of a negative Destiny card;
- property purchase, development ordering, next-turn delivery, and increased
  rent after development;
- Jail entry by timeout and the following `Serve sentence` state;
- full-browser-close recovery with wallet reauthentication, the correct seat,
  identical remaining timer, and identical event history;
- Start rewards under the 98% net economy and jackpot loss, carry-over, and
  win announcements for both clients;
- finite bank reserve exhaustion and a correctly explained partial positive
  card reward;
- direct bankruptcy when the bank had no liquidity for an emergency buyback;
- sound mute and unmute;
- Chrome and Brave desktop clients;
- English, Portuguese, and Spanish presentation;
- iPhone SE portrait and landscape viewport coverage;
- real Android Brave invitation loading, mobile-wallet connection, and SIWE
  sign-in; and
- identical final results on both clients, browser-close recovery of those
  results, and visible match id.

No blocking or accepted cosmetic limitation was identified during the session.

### Mobile paid-admission follow-up

On the deployed `oqqqymzy` candidate, a real mobile wallet using Brave on
Android created a paid room, completed the wallet payment, was admitted to its
paid seat, and entered a three-player match alongside two desktop clients. This
closes the mobile allowance, payment, verification, and admission check; the
mobile client did not merely stop after SIWE sign-in.

## Settlement and Audit Evidence

- Final revision: `137`.
- Dice rolls: `38`; jackpot draws: `6`.
- Evidence SHA-256:
  `03ae48f3b7a9743090d7945e8a15bbf4d6bbebfd4d2fe8f6ee6d8bbdeaef39f1`.
- Gross admitted buy-in: `0.2 EVA`.
- Admission referral: `0.004 EVA`.
- Verified net game pool: `0.196 EVA`.
- Player total due: `0.123607 EVA`.
- Gameplay referral ledger: `0.054309 EVA`.
- Burn ledger: `0.018084 EVA`.
- Conservation delta: zero.
- The compact journal returned all 137 authoritative revisions and ended with
  bankruptcy, final settlement, and `game_ended` in one persisted revision.
- Settlement discovery returned the match once at cursor `1`, with finalized
  revision `137` and `has_more: false`.

## Emergency-liquidation follow-up

Paid three-player match `ca62e202-3786-470b-b09f-9178e5e65e59` closed the final
V1-11 check on deployed build `oqqqymzy`. At revision `171`, Player 3 drew
`destiny_asics_customs` with a `0.003136 EVA` obligation and insufficient
balance. At revision `172`, the authenticated compact journal recorded:

- four deterministic machine-lot liquidations;
- `0.002385 EVA` credited to cover the exact shortfall;
- `0.000751 EVA` of excess nominal value correctly forfeited;
- complete resolution of the negative card;
- replenishment leaving `0.008199 EVA` in the bank reserve;
- one `emergency_liquidation_completed` event; and
- no player-elimination event.

The obligation resolved, Player 3 remained active, and the match continued.
Together with the mobile paid-admission follow-up, this closes every fixed
V1-11 production-acceptance condition.
