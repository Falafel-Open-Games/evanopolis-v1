# Evanopolis V1 Delivery Dashboard

Status: **canonical execution dashboard**  
Baseline frozen: 2026-11-30  
Progress: **12 of 13 milestones complete; 1 remaining**

This is the single operational source for answering “what remains for V1?”.
The rulebook remains authoritative for game rules and the completion checklist
remains authoritative for formal client acceptance, but daily execution and
progress counting happen here.

## Counting Rules

- The dashboard has exactly **13 permanent milestones**, `V1-01` through
  `V1-13`.
- A newly discovered task must be assigned to an existing milestone. It does
  not increase the milestone count.
- Adding, removing, or splitting a milestone is a V1 scope change and requires
  an explicit decision recorded in this document.
- A milestone becomes complete only when its evidence is linked or summarized
  here. Work that is implemented but not yet validated remains in progress.
- Deferred ideas and post-V1 improvements do not appear as incomplete V1 work.

## Dashboard

| ID | Milestone | Status | Completion evidence / remaining exit condition |
| --- | --- | --- | --- |
| V1-01 | Production paid entry | ✅ Complete | AWS acceptance with real wallets covers SIWE/JWT, room creation, creator-attributed invitations, allowance and payment, verified gross/net admission, atomic seat reservation, one wallet per seat, stable seat recovery, reconnect, and final settlement. On-chain receipts confirmed the intended direct referrers and exact `2%` referral plus `98%` custody split. External referral-contract limitations are recorded in the operator handoff. |
| V1-02 | Secure and authoritative match | ✅ Complete | Server-authoritative commands, private RNG seed, commitment/reveal, deterministic replay inputs, paid admission enforcement, and stale-revision recovery are implemented and tested. |
| V1-03 | Approved V1 rules and scope | ✅ Complete | The rulebook freezes cards, Jail, timer, ticket scaling, bank split, insolvency, ranking, jackpot, special properties, admission, and the V1 scope boundary. |
| V1-04 | Turn lifecycle and reconnection | ✅ Complete | The universal 90-second timer, connected/offline timeout behavior, automatic obligation resolution, reconnect, browser refresh, JWT reauthentication, and state restoration were manually validated. |
| V1-05 | Finite economy, liquidation, and bankruptcy | ✅ Complete | Exact micro-EVA accounting, finite-bank rewards, deterministic emergency liquidation, bank-funded buybacks, bankruptcy, timeout parity, UI summaries, and monetary conservation were implemented and validated through completed matches. |
| V1-06 | Progressive jackpot | ✅ Complete | Funding, deterministic six-segment draw, approved roulette UI, payout, carry-over, reconnect behavior, and match-end settlement were implemented and validated in a completed three-player match. |
| V1-07 | Development pacing and portfolio UX | ✅ Complete | Two pending orders, opponent-turn ordering, next-turn delivery, sole-developable-terrain exception, portfolio layering/copy, and full-match playability were merged in PR #36. |
| V1-08 | Final ranking and prize settlement | ✅ Complete | The server persists elimination order and one immutable final settlement, combines and zeros the locked fund, remaining reserve, and unawarded jackpot, and allocates exact `60/40` or `50/30/20` awards with first-place remainder. The approved shared results screen renders the authoritative standings for two through six players in English, Spanish, and Portuguese. A completed local two-player match verified identical results for both clients, exact game-balance/prize totals, browser refresh, and reopening from the same link. |
| V1-09 | Settlement evidence and query API | ✅ Complete | AWS acceptance returned schema-v2 evidence for the final paid match with both wallets, gross/net payment logs, referrer hints, ranking, awards, admission referral, gameplay referral, burn, RNG commitment/reveal, zero conservation delta, and stable SHA-256 identity. The compact journal returned all 137 authoritative revisions, and transactional discovery returned the match once at cursor `1`. Evanopolis records evidence and never executes external transfers. |
| V1-10 | Active-match persistence and recovery | ✅ Complete | PostgreSQL persists every accepted authoritative transition before broadcast and rejects stale stored revisions. Automated restart coverage proves that state and an in-progress turn survive without replay. A live two-player match with properties, delivered and pending developments, cards, Jail, balances, and 85 revisions was restarted against the same PostgreSQL database: both clients recovered their seats and exact state, no transition was duplicated, and the active player received a fresh 90-second deadline because nobody could act during the outage. A later AWS deployment exposed and fixed an order-sensitive paid-admission evidence comparison; the original three-player paid match then recovered all desktop and mobile seats from revision 238 and completed normally at revision 375 without migration or replay. Ordinary player reconnects continue using the original deadline. |
| V1-11 | Final production acceptance | ✅ Complete | The December 1 final-build paid match covered room entry through settlement, reconnect and wallet reauthentication, synchronized timers and logs, timeout, cards, Jail, jackpot, finite-bank partial rewards, development, bankruptcy, ranking, result recovery, sound, three languages, Chrome/Brave, and iPhone SE widths. Follow-up acceptance on build `oqqqymzy` used a real mobile wallet in Brave on Android to create and pay for a room, obtain its verified paid seat, and enter a three-player match with two desktop clients. That match proved emergency liquidation, recovery across an AWS deployment, continued play through 375 revisions, complete-city rent calculation and UI, final bankruptcy, immutable schema-v2 settlement, and zero conservation delta. No blocking or accepted cosmetic limitation was found. See [the acceptance record](2026-12-01-final-aws-acceptance.md). |
| V1-12 | Frozen release package | ✅ Complete | Public prerelease [`v1.0.0-rc.4`](https://github.com/Falafel-Open-Games/evanopolis-v1/releases/tag/v1.0.0-rc.4) freezes source revision `b14a0cece34d`, build `vwtluwoo`, checksummed web, deployment-verifier, settlement-consumer, manifests, and digest-pinned game, Rooms API, and tabletop-auth images. Every packaged checksum passed. The verifier shipped inside the release passed against the official AWS deployment for auth, rooms, exact game and wrapper versions, JS/WASM/PCK assets, and the WebSocket protocol; its `release-deployment-evidence.json` is attached to the release. RC4 includes the mobile fullscreen and action-layout fixes, paid-seat recovery across server restarts, clarified reconnect navigation, and the final recovery acceptance record. The digest-only quickstart and audited backup, upgrade, and rollback runbook complete the operator package. |
| V1-13 | Client deployment and final handoff | ⬜ Pending | Deploy the pinned package entirely on client-controlled infrastructure, run end-to-end smoke checks, confirm operator access to logs/diagnostics, deliver source/artifacts/licenses/known limitations, and obtain final acceptance. |

## Tracked Delivery Artifacts

These are explicit exit items within the 13 milestones above and do not add new
milestones to the fixed count.

| Ref | Parent | Artifact | Status | Exit condition |
| --- | --- | --- | --- | --- |
| V1-01-AF | V1-01 / V1-09 | Affiliate attribution | ✅ Complete | AWS acceptance confirmed `C -> B -> A` invitation hints, successful paid admissions, `0.002 EVA` referral funding and `0.098 EVA` net custody per `0.1 EVA` ticket, persisted evidence, and exact gross conservation. The external `MultiLevelReferral` contract permits cyclic immutable mappings and requires affiliates to call `withdrawRewards()`; the client-facing risk, recommended contract fix, and scope boundary are recorded in the operator handoff. Evanopolis must not repay the admission referral. |
| V1-09-RC | V1-09 / V1-12 | Settlement consumer reference | ✅ Complete | The versioned [reference consumer](../../examples/settlement-consumer/README.md) durably polls discovery, verifies the evidence hash, admission receipts, and monetary conservation, and enforces settlement and per-transfer idempotency. It emits only player, gameplay-referral, and burn obligations still due, never duplicates the admission-time 2% referral, defaults to dry-run, contains no private key, and delegates signing and receipt policy to a replaceable idempotent custody executor. Focused tests cover transfer construction, tamper and conservation rejection, exact micro-EVA conversion, durable cursor state, and duplicate discovery. |

## Remaining Execution Order

The remaining count is fixed at one milestone:

1. `V1-13` — client deployment and final handoff.

Work may overlap when safe, but completing a subtask does not renumber the
queue. When a milestone closes, its status changes in place and the remaining
count decreases by exactly one.

## Reconciliation With Earlier Lists

Seven delivery summaries were recovered from the local conversation history.
They progressively tracked:

- jackpot, insolvency/liquidation, ranking/prizes, and economy signoff;
- custom-ticket rounding and development pacing discovered during validation;
- persistence, settlement evidence/API, final acceptance, release, and handoff.

The apparent lack of progress came from removing completed items while
expanding the remaining delivery phases into new top-level list entries. This
dashboard preserves both completed work and the fixed finish line. Custom-ticket
rounding belongs to `V1-05`; development pacing belongs to `V1-07`; browser,
mobile, language, and complete-match checks belong to `V1-11`; runbooks and
automation belong to `V1-12`. They are not additional milestones.

## Next Action

Use the frozen `V1-12` package for the client-controlled deployment and handoff
in `V1-13`. The consuming system, not Evanopolis, executes post-match
transfers.

