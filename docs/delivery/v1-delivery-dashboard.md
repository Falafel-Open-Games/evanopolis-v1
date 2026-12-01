# Evanopolis V1 Delivery Dashboard

Status: **canonical execution dashboard**  
Baseline frozen: 2026-11-30  
Progress: **9 of 13 milestones complete; 4 remaining**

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
| V1-01 | Production paid entry | ✅ Complete | SIWE/JWT, room creation, invitations, payment verification, atomic seat reservation, one wallet per seat, stable seat identity, and expired-session recovery were accepted on AWS with real wallets. |
| V1-02 | Secure and authoritative match | ✅ Complete | Server-authoritative commands, private RNG seed, commitment/reveal, deterministic replay inputs, paid admission enforcement, and stale-revision recovery are implemented and tested. |
| V1-03 | Approved V1 rules and scope | ✅ Complete | The rulebook freezes cards, Jail, timer, ticket scaling, bank split, insolvency, ranking, jackpot, special properties, admission, and the V1 scope boundary. |
| V1-04 | Turn lifecycle and reconnection | ✅ Complete | The universal 90-second timer, connected/offline timeout behavior, automatic obligation resolution, reconnect, browser refresh, JWT reauthentication, and state restoration were manually validated. |
| V1-05 | Finite economy, liquidation, and bankruptcy | ✅ Complete | Exact micro-EVA accounting, finite-bank rewards, deterministic emergency liquidation, bank-funded buybacks, bankruptcy, timeout parity, UI summaries, and monetary conservation were implemented and validated through completed matches. |
| V1-06 | Progressive jackpot | ✅ Complete | Funding, deterministic six-segment draw, approved roulette UI, payout, carry-over, reconnect behavior, and match-end settlement were implemented and validated in a completed three-player match. |
| V1-07 | Development pacing and portfolio UX | ✅ Complete | Two pending orders, opponent-turn ordering, next-turn delivery, sole-developable-terrain exception, portfolio layering/copy, and full-match playability were merged in PR #36. |
| V1-08 | Final ranking and prize settlement | ✅ Complete | The server persists elimination order and one immutable final settlement, combines and zeros the locked fund, remaining reserve, and unawarded jackpot, and allocates exact `60/40` or `50/30/20` awards with first-place remainder. The approved shared results screen renders the authoritative standings for two through six players in English, Spanish, and Portuguese. A completed local two-player match verified identical results for both clients, exact game-balance/prize totals, browser refresh, and reopening from the same link. |
| V1-09 | Settlement evidence and query API | 🟡 In progress | Settlement evidence was accepted on AWS with a completed three-player paid match: all wallets, payment logs, ranking, awards, referral, burn, RNG commitment/reveal, conservation, repeated response, and stable SHA-256 digest matched. The remaining journal slice persists each authoritative revision atomically with compact accepted actions, events, and state hashes, and exposes it through the authenticated read-only API. Journal CI and operator validation remain. Evanopolis never executes external transfers. |
| V1-10 | Active-match persistence and recovery | ✅ Complete | PostgreSQL persists every accepted authoritative transition before broadcast and rejects stale stored revisions. Automated restart coverage proves that state and an in-progress turn survive without replay. A live two-player match with properties, delivered and pending developments, cards, Jail, balances, and 85 revisions was restarted against the same PostgreSQL database: both clients recovered their seats and exact state, no transition was duplicated, and the active player received a fresh 90-second deadline because nobody could act during the outage. Ordinary player reconnects continue using the original deadline. |
| V1-11 | Final production acceptance | ⬜ Pending | Run one paid match on the final AWS build from room creation through settlement. Cover reconnect, timeout, cards, Jail, jackpot, liquidation, development, ranking, event history, sound, three languages, supported desktop browsers, smartphone width, and one mobile-wallet path. Record accepted cosmetic limitations. |
| V1-12 | Frozen release package | ⬜ Pending | Produce a single pinned RC with matching game-server and Rooms API images, immutable `tabletop-auth`, web bundle, source revision, digests, checksums, environment contract, automated coverage, health checks, backup, upgrade, and rollback instructions. |
| V1-13 | Client deployment and final handoff | ⬜ Pending | Deploy the pinned package entirely on client-controlled infrastructure, run end-to-end smoke checks, confirm operator access to logs/diagnostics, deliver source/artifacts/licenses/known limitations, and obtain final acceptance. |

## Remaining Execution Order

The remaining count is fixed at four milestones:

1. `V1-09` — settlement evidence and query API;
2. `V1-11` — final production acceptance;
3. `V1-12` — frozen release package;
4. `V1-13` — client deployment and final handoff.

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

Complete the remaining `V1-09` journal slice: land the append-only PostgreSQL
journal and authenticated lookup, then validate a new AWS match has contiguous
revisions, accepted actions, emitted events, and stable state hashes. The
consuming system, not Evanopolis, executes external transfers.

