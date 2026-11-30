# 0104 — Emergency Liquidation and Insolvency

Status: implemented and covered by automated rule tests.

## Result

- Mandatory rent and negative-card debt now run a complete solvency preflight.
- Solvent players automatically liquidate only the assets required by the
  approved deterministic order and pay normally. Any value from the final
  asset beyond the remaining shortfall enters the bank reserve, leaving the
  rescued player with no spendable balance after payment.
- Insolvent players do not perform intermediate sales before the approved
  player-creditor or bank-creditor bankruptcy settlement.
- Pending orders transfer with player-creditor terrain; bank-creditor
  bankruptcy clears returned property, development, and orders.
- Explicit resolution and turn-timeout resolution use the same rule path.
- A timeout before rolling now performs the roll and resolves its consequences,
  so an inactive player cannot remain indefinitely safe on one board space.
- V1 adds no separate inactivity fine; the automatic movement is the penalty and
  preserves the normal board economy.
- The old `request_accept_game_over` action is replaced by the neutral
  `request_resolve_insolvency` action.
- The client shows `RESOLVE DEBT` and one compact summary such as
  `PLAYER 2 liquidated 3 developments and 2 properties to cover a 0.8 EVA debt`.

## Verification

- Game-server unit tests cover liquidation order, equal-price board-order
  tie-breaking, excess transfer to the bank reserve, successful rent and card
  payments, both
  bankruptcy creditor types, pending-order transfer, timeout parity, and game
  end after elimination. Timeout coverage also verifies automatic movement and
  rent settlement before the turn advances.
- Game-server transport integration tests pass.
- Godot server-client scene checks and the Web export pass.
- The focused liquidation-summary UI assertion passes. The broader Godot test
  script still reports its pre-existing observer-card timing assertions after
  the new assertion has completed.
