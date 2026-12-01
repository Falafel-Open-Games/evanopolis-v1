/*
 * Multiplayer-core adapter for the Evanopolis V1 ruleset.
 * Owns command dispatch, validation flow, public definitions, and public snapshots.
 */

import { createHash, randomBytes } from "node:crypto";
import type {
  CommandEnvelope,
  MatchEvent,
  MatchContext,
  RulesAdapter,
  RulesCommandOutcome,
  RulesInitialStateOptions
} from "../multiplayer-core/types.js";
import { buildEvanopolisBoardV1, EvanopolisBoardSize, spaceAt } from "./board-v1.js";
import {
  distributePurchasePayment,
  payRewardFromBank,
  type PurchasePaymentDistribution
} from "./bank-reserve.js";
import {
  createInitialCardDecks,
  buildEvanopolisCardDecks,
  drawCardForLanding
} from "./cards.js";
import { rollDice } from "./dice.js";
import { drawJackpot } from "./jackpot.js";
import {
  developmentEligibleTerrainCount,
  deliverDevelopmentOrdersForPlayer,
  hasPendingDevelopmentOrderForSpace,
  MaxPendingDevelopmentOrdersPerPlayer,
  nextDevelopmentOrderForSpace,
  pendingDevelopmentOrderCount,
  spaceById,
  type EvanopolisDevelopmentOrder,
  type EvanopolisTerrainOwnership
} from "./development-orders.js";
import {
  applyImporterCommissions,
  importerCommissionsForOrder,
  ownerForSpace,
  ownerForSpecialProperty,
  pendingRentForLanding,
  transferSpecialPropertyOwnership,
  transferTerrainOwnership
} from "./economy.js";
import type {
  EvanopolisDefinition,
  EvanopolisFinalSettlement,
  EvanopolisMatchState,
  EvanopolisPlayerState,
  EvanopolisSnapshot,
  EvanopolisSpecialPropertyOwnership
} from "./evanopolis-state.js";
import {
  economyProfileForTier,
  initialBankReserveForMatch,
  initialJackpotForMatch,
  type EvanopolisEntryFeeTier
} from "./economy-profile.js";
import { formatEvaMicro } from "./eva-money.js";
import { createFinalSettlement } from "./final-settlement.js";
import {
  clearBankruptPlayerAssets,
  emergencyLiquidationForObligation,
  transferPendingOrdersToCreditor
} from "./emergency-liquidation.js";
import {
  applyCardEffect,
  applyDevelopmentRefunds,
  canAffordCardEffect,
  creditPlayer,
  debitPlayer,
  markPlayerGameOver,
  transferBetweenPlayers,
  transferGameOverAssets
} from "./player-ledger.js";
import { assertDefined } from "./rule-utils.js";
import {
  activePlayers,
  addJailedPlayer,
  availableActions,
  isPlayerJailed,
  nextActivePlayerIndex,
  removeJailedPlayer,
  startRewardMicroForMove,
  winnerPlayerId
} from "./turn-state.js";

const SalidaJackpotFreeRollReward = 1;

export type {
  EvanopolisCardDeckDefinition,
  EvanopolisCardDeckId,
  EvanopolisCardDeckState,
  EvanopolisCardDefinition,
  EvanopolisCardEffect,
  EvanopolisCardEffectType,
  EvanopolisDefinition,
  EvanopolisMatchState,
  EvanopolisPendingCardResolution,
  EvanopolisPendingRent,
  EvanopolisPlayerStatus,
  EvanopolisSnapshot
} from "./evanopolis-state.js";

export class EvanopolisRulesAdapter
  implements RulesAdapter<EvanopolisMatchState, EvanopolisSnapshot, EvanopolisDefinition>
{
  createInitialState(
    match_id: string,
    player_count: number,
    options: RulesInitialStateOptions = {}
  ): EvanopolisMatchState {
    const random_seed = String(options.random_seed ?? randomBytes(32).toString("hex"));
    const entry_fee_tier = parseInitialEntryFeeTier(options.entry_fee_tier);
    // Only a custom tier takes its ticket from the options; a preset ticket is
    // checked against its tier just below.
    const custom_ticket_micro = entry_fee_tier === "custom" ? Number(options.ticket_micro) : undefined;
    const requested_game_pool_micro = options.game_pool_micro_per_player === undefined
      ? undefined
      : Number(options.game_pool_micro_per_player);
    const economy_profile = economyProfileForTier(
      entry_fee_tier,
      custom_ticket_micro,
      requested_game_pool_micro
    );
    const ticket_micro = economy_profile.ticket_micro;
    if (options.ticket_micro !== undefined && Number(options.ticket_micro) !== ticket_micro) {
      throw new Error(`Ticket micro amount does not match ${entry_fee_tier} economy`);
    }
    const ticket_eva = Number(formatEvaMicro(ticket_micro));
    const player_starting_balance_micro = economy_profile.player_starting_balance_micro;
    const raw_eva_scale_micro = economy_profile.raw_eva_scale_micro;
    const jackpot_balance_micro = initialJackpotForMatch(economy_profile, player_count);
    const bank_reserve_micro = initialBankReserveForMatch(economy_profile, player_count);
    const player_starting_balance_eva = Number(formatEvaMicro(player_starting_balance_micro));
    return {
      match_id,
      random_seed,
      dice_roll_count: 0,
      jackpot_draw_count: 0,
      ticket_eva,
      entry_fee_tier,
      ticket_micro,
      admission_referral_micro_per_player: economy_profile.admission_referral_micro,
      game_pool_micro_per_player: economy_profile.game_pool_micro,
      player_starting_balance_micro,
      raw_eva_scale_micro,
      jackpot_balance_micro,
      bank_reserve_micro,
      final_prize_fund_micro: 0,
      referral_balance_micro: 0,
      burned_eva_micro: 0,
      elimination_order: [],
      final_settlement: null,
      active_player_index: 0,
      has_rolled_current_turn: false,
      players: Array.from({ length: player_count }, (_value, index) => ({
        player_id: `player_${index + 1}`,
        position: 0,
        status: "active",
        eva_balance: player_starting_balance_eva,
        eva_balance_micro: player_starting_balance_micro
      })),
      card_decks: createInitialCardDecks(random_seed),
      terrain_ownership: [],
      special_property_ownership: [],
      terrain_developments: [],
      development_orders: [],
      next_development_order_index: 1,
      pending_rent: null,
      pending_card_resolution: null,
      dice: null,
      jailed_player_ids: []
    };
  }

  handleCommand(
    state: EvanopolisMatchState,
    command: CommandEnvelope,
    context: MatchContext
  ): RulesCommandOutcome<EvanopolisMatchState> {
    if (context.phase !== "active") {
      return {
        accepted: false,
        reason: "match_not_active"
      };
    }

    if (command.type === "request_roll") {
      return this.handleRoll(state, command);
    }
    if (command.type === "request_purchase_property") {
      return this.handlePurchaseProperty(state, command);
    }
    if (command.type === "request_purchase_special_property") {
      return this.handlePurchaseSpecialProperty(state, command);
    }
    if (command.type === "request_order_development") {
      return this.handleOrderDevelopment(state, command, context);
    }
    if (command.type === "request_pay_rent") {
      return this.handlePayRent(state, command);
    }
    if (command.type === "request_resolve_insolvency" || command.type === "request_declare_bankruptcy") {
      if (!availableActions(state, context, command.player_id).includes(command.type)) {
        return {
          accepted: false,
          reason: "action_not_available"
        };
      }
      return this.handleResolveInsolvency(state, command);
    }
    if (command.type === "request_resolve_card") {
      return this.handleResolveCard(state, command);
    }
    if (command.type === "request_end_turn") {
      return this.handleEndTurn(state, command);
    }
    return {
      accepted: false,
      reason: "unknown_command"
    };
  }

  activePlayerId(state: EvanopolisMatchState): string | undefined {
    return state.players[state.active_player_index]?.player_id;
  }

  handleTurnTimeout(
    state: EvanopolisMatchState
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const timed_out_player = state.players[state.active_player_index];
    if (timed_out_player === undefined || timed_out_player.status !== "active") {
      return { accepted: false, reason: "active_player_missing" };
    }

    const timeout_event: MatchEvent = {
      type: "turn_timed_out",
      player_id: timed_out_player.player_id
    };
    let timed_out_state = state;
    const automatic_events: MatchEvent[] = [];
    if (
      !state.has_rolled_current_turn
      && state.pending_card_resolution === null
      && state.pending_rent === null
      && !isPlayerJailed(state, timed_out_player.player_id)
    ) {
      const automatic_roll = this.handleRoll(state, {
        type: "request_roll",
        match_id: state.match_id,
        client_id: "turn-timeout",
        player_id: timed_out_player.player_id,
        seen_revision: 0,
        payload: {}
      });
      if (!automatic_roll.accepted) {
        return automatic_roll;
      }
      timed_out_state = automatic_roll.state;
      automatic_events.push(...(automatic_roll.events ?? []));
    }

    const active_player = timed_out_state.players[timed_out_state.active_player_index];
    if (active_player === undefined || active_player.status !== "active") {
      return { accepted: false, reason: "active_player_missing_after_timeout_roll" };
    }
    let resolution: RulesCommandOutcome<EvanopolisMatchState> | null = null;
    if (timed_out_state.pending_card_resolution !== null) {
      resolution = canAffordCardEffect(active_player, timed_out_state.pending_card_resolution)
        ? this.resolvePendingCard(timed_out_state, active_player)
        : this.resolvePendingCardInsolvency(timed_out_state, active_player);
    } else if (timed_out_state.pending_rent !== null) {
      resolution = active_player.eva_balance_micro >= timed_out_state.pending_rent.rent_micro
        ? this.payPendingRent(timed_out_state, active_player)
        : this.resolvePendingRentInsolvency(timed_out_state, active_player);
    }

    if (resolution !== null) {
      if (!resolution.accepted) {
        return resolution;
      }
      const turn_already_advanced = resolution.state.active_player_index !== state.active_player_index;
      if (turn_already_advanced) {
        return {
          accepted: true,
          state: resolution.state,
          events: [
            timeout_event,
            ...automatic_events,
            ...withLiquidationSummaryLast(resolution.events ?? [])
          ]
        };
      }
      const advanced = this.advanceTurn(resolution.state, true);
      if (!advanced.accepted) {
        return advanced;
      }
      return {
        accepted: true,
        state: advanced.state,
        events: [
          timeout_event,
          ...automatic_events,
          ...withLiquidationSummaryLast([
            ...(resolution.events ?? []),
            ...(advanced.events ?? [])
          ])
        ]
      };
    }

    const advanced = this.advanceTurn(timed_out_state, true);
    if (!advanced.accepted) {
      return advanced;
    }
    return {
      accepted: true,
      state: advanced.state,
      events: [timeout_event, ...automatic_events, ...(advanced.events ?? [])]
    };
  }

  buildPublicDefinition(state: EvanopolisMatchState): EvanopolisDefinition {
    return {
      match_id: state.match_id,
      ruleset_id: "evanopolis_v1",
      random_seed_commitment: commitRandomSeed(state.random_seed),
      ticket_eva: state.ticket_eva,
      entry_fee_tier: state.entry_fee_tier,
      ticket_micro: state.ticket_micro,
      admission_referral_micro_per_player: state.admission_referral_micro_per_player,
      game_pool_micro_per_player: state.game_pool_micro_per_player,
      player_starting_balance_micro: state.player_starting_balance_micro,
      raw_eva_scale_micro: state.raw_eva_scale_micro,
      initial_jackpot_balance_micro: state.jackpot_balance_micro,
      initial_bank_reserve_micro: state.bank_reserve_micro,
      initial_final_prize_fund_micro: state.final_prize_fund_micro,
      spaces: buildEvanopolisBoardV1(state.raw_eva_scale_micro),
      card_decks: buildEvanopolisCardDecks(state.raw_eva_scale_micro)
    };
  }

  buildPublicSnapshot(
    state: EvanopolisMatchState,
    context: MatchContext,
    local_client_id?: string
  ): EvanopolisSnapshot {
    const local_player = context.players.find((player) => player.client_id === local_client_id);
    return {
      match_id: state.match_id,
      revision: context.revision,
      phase: context.phase,
      random_seed_commitment: commitRandomSeed(state.random_seed),
      ...(context.phase === "finished" ? { random_seed_reveal: state.random_seed } : {}),
      dice_roll_count: state.dice_roll_count,
      jackpot_draw_count: state.jackpot_draw_count,
      ticket_eva: state.ticket_eva,
      entry_fee_tier: state.entry_fee_tier,
      ticket_micro: state.ticket_micro,
      admission_referral_micro_per_player: state.admission_referral_micro_per_player,
      game_pool_micro_per_player: state.game_pool_micro_per_player,
      jackpot_balance_micro: state.jackpot_balance_micro,
      bank_reserve_micro: state.bank_reserve_micro,
      final_prize_fund_micro: state.final_prize_fund_micro,
      referral_balance_micro: state.referral_balance_micro,
      burned_eva_micro: state.burned_eva_micro,
      elimination_order: state.elimination_order,
      final_settlement: state.final_settlement,
      has_rolled_current_turn: state.has_rolled_current_turn,
      ...(local_player === undefined ? {} : { local_player_id: local_player.player_id }),
      active_player_id: state.players[state.active_player_index]?.player_id ?? "",
      turn_deadline_at: context.turn_deadline_at,
      winner_player_id: winnerPlayerId(state),
      players: state.players.map((player) => {
        const seat = context.players.find((candidate) => candidate.player_id === player.player_id);
        return {
          ...player,
          joined: seat !== undefined,
          connected: seat?.connected ?? false
        };
      }),
      spectators: context.spectators.map((spectator) => ({
        spectator_id: spectator.spectator_id,
        connected: spectator.connected
      })),
      terrain_ownership: state.terrain_ownership,
      special_property_ownership: state.special_property_ownership,
      terrain_developments: state.terrain_developments,
      development_orders: state.development_orders,
      pending_rent: state.pending_rent,
      pending_card_resolution: state.pending_card_resolution,
      dice: state.dice,
      jailed_player_ids: state.jailed_player_ids,
      available_actions: availableActions(state, context, local_player?.player_id),
      recent_events: context.recent_events ?? []
    };
  }

  private handleRoll(state: EvanopolisMatchState, command: CommandEnvelope): RulesCommandOutcome<EvanopolisMatchState> {
    const active_player = state.players[state.active_player_index];
    if (active_player === undefined || command.player_id !== active_player.player_id) {
      return {
        accepted: false,
        reason: "not_active_player"
      };
    }
    if (active_player.status !== "active") {
      return {
        accepted: false,
        reason: "player_game_over"
      };
    }
    if (state.has_rolled_current_turn) {
      return {
        accepted: false,
        reason: "turn_already_rolled"
      };
    }
    if (isPlayerJailed(state, active_player.player_id)) {
      return {
        accepted: false,
        reason: "player_jailed"
      };
    }

    const dice = rollDice(state.random_seed, state.dice_roll_count);
    const from_position = active_player.position;
    const to_position = (active_player.position + dice.total) % EvanopolisBoardSize;
    const start_reward_micro = startRewardMicroForMove(
      EvanopolisBoardSize,
      from_position,
      dice.total,
      state.raw_eva_scale_micro
    );
    const start_reward_payout = payRewardFromBank(
      start_reward_micro,
      state.bank_reserve_micro
    );
    const actual_start_reward_micro = start_reward_payout.actual_amount_micro;
    const start_reward_eva = Number(formatEvaMicro(actual_start_reward_micro));
    const pending_rent = pendingRentForLanding(state, active_player.player_id, to_position);
    const card_draw = drawCardForLanding(
      state.card_decks,
      active_player.player_id,
      to_position,
      state.raw_eva_scale_micro
    );
    const jail_event: MatchEvent[] = spaceAt(to_position, state.raw_eva_scale_micro)?.kind === "jail"
      ? [
        {
          type: "player_jailed",
          player_id: active_player.player_id,
          space_id: "jail",
          skip_turns: 1
        }
      ]
      : [];
    const moved_players = state.players.map((player) => {
      if (player.player_id !== active_player.player_id) {
        return player;
      }
      return {
        ...player,
        position: to_position
      };
    });
    const start_reward_players = actual_start_reward_micro > 0
      ? creditPlayer(moved_players, active_player.player_id, actual_start_reward_micro)
      : moved_players;
    const start_reward_events: MatchEvent[] = start_reward_micro > 0
      ? [
        {
          type: "start_bonus_collected",
          player_id: active_player.player_id,
          from_position,
          to_position,
          amount_eva: start_reward_eva,
          amount_micro: actual_start_reward_micro,
          nominal_amount_micro: start_reward_micro,
          bank_reserve_after_micro: start_reward_payout.bank_reserve_micro,
          jackpot_free_rolls_awarded: SalidaJackpotFreeRollReward,
          exact_landing: to_position === 0
        }
      ]
      : [];
    const should_draw_jackpot = start_reward_micro > 0 && state.jackpot_balance_micro > 0;
    const jackpot_draw = should_draw_jackpot
      ? drawJackpot(state.random_seed, state.jackpot_draw_count, state.active_player_index)
      : null;
    const jackpot_award_micro = jackpot_draw?.won ? state.jackpot_balance_micro : 0;
    const players = jackpot_award_micro > 0
      ? creditPlayer(start_reward_players, active_player.player_id, jackpot_award_micro)
      : start_reward_players;
    const jackpot_balance_micro = jackpot_draw?.won ? 0 : state.jackpot_balance_micro;
    const jackpot_events: MatchEvent[] = jackpot_draw === null
      ? []
      : [
        {
          type: "jackpot_drawn",
          player_id: active_player.player_id,
          draw_index: state.jackpot_draw_count,
          segment_index: jackpot_draw.segment_index,
          player_segment_index: state.active_player_index,
          won: jackpot_draw.won,
          jackpot_balance_before_micro: state.jackpot_balance_micro,
          jackpot_balance_before_eva: Number(formatEvaMicro(state.jackpot_balance_micro)),
          amount_micro: jackpot_award_micro,
          amount_eva: Number(formatEvaMicro(jackpot_award_micro)),
          jackpot_balance_after_micro: jackpot_balance_micro,
          exact_landing: to_position === 0
        }
      ];

    return {
      accepted: true,
      state: {
        ...state,
        dice_roll_count: state.dice_roll_count + 1,
        jackpot_draw_count: state.jackpot_draw_count + (jackpot_draw === null ? 0 : 1),
        has_rolled_current_turn: true,
        jackpot_balance_micro,
        bank_reserve_micro: start_reward_payout.bank_reserve_micro,
        players,
        card_decks: card_draw.card_decks,
        pending_rent,
        pending_card_resolution: card_draw.pending_card_resolution,
        dice,
        jailed_player_ids: jail_event.length > 0
          ? addJailedPlayer(state, active_player.player_id)
          : state.jailed_player_ids
      },
      events: [
        {
          type: "dice_rolled",
          player_id: active_player.player_id,
          die_1: dice.die_1,
          die_2: dice.die_2,
          total: dice.total,
          from_position,
          to_position
        },
        ...start_reward_events,
        ...jackpot_events,
        ...jail_event,
        ...card_draw.events
      ]
    };
  }

  private handlePurchaseProperty(
    state: EvanopolisMatchState,
    command: CommandEnvelope
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const active_player = state.players[state.active_player_index];
    if (active_player === undefined || command.player_id !== active_player.player_id) {
      return {
        accepted: false,
        reason: "not_active_player"
      };
    }
    if (active_player.status !== "active") {
      return {
        accepted: false,
        reason: "player_game_over"
      };
    }
    if (!state.has_rolled_current_turn) {
      return {
        accepted: false,
        reason: "roll_required"
      };
    }
    if (state.pending_rent !== null) {
      return {
        accepted: false,
        reason: "rent_payment_required"
      };
    }
    if (state.pending_card_resolution !== null) {
      return {
        accepted: false,
        reason: "card_resolution_required"
      };
    }

    const space = spaceAt(active_player.position, state.raw_eva_scale_micro);
    if (space?.kind !== "terrain") {
      return {
        accepted: false,
        reason: "space_not_purchasable"
      };
    }
    if (ownerForSpace(state, space.space_id) !== undefined) {
      return {
        accepted: false,
        reason: "property_already_owned"
      };
    }

    const price_eva = space.purchase_price_eva ?? 0;
    const price_micro = space.purchase_price_micro ?? 0;
    if (active_player.eva_balance_micro < price_micro) {
      return {
        accepted: false,
        reason: "insufficient_eva"
      };
    }

    const ownership: EvanopolisTerrainOwnership = {
      space_id: space.space_id,
      owner_player_id: active_player.player_id
    };
    const distribution = distributePurchasePayment(price_micro);

    return {
      accepted: true,
      state: {
        ...state,
        players: debitPlayer(state.players, active_player.player_id, price_micro),
        ...balancesAfterPurchasePayment(state, distribution),
        terrain_ownership: [...state.terrain_ownership, ownership]
      },
      events: [
        {
          type: "property_purchased",
          player_id: active_player.player_id,
          space_id: space.space_id,
          price_eva,
          price_micro
        },
        purchasePaymentDistributedEvent(state, distribution, "terrain_purchase", active_player.player_id, space.space_id)
      ]
    };
  }

  private handlePurchaseSpecialProperty(
    state: EvanopolisMatchState,
    command: CommandEnvelope
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const active_player = state.players[state.active_player_index];
    if (active_player === undefined || command.player_id !== active_player.player_id) {
      return {
        accepted: false,
        reason: "not_active_player"
      };
    }
    if (active_player.status !== "active") {
      return {
        accepted: false,
        reason: "player_game_over"
      };
    }
    if (!state.has_rolled_current_turn) {
      return {
        accepted: false,
        reason: "roll_required"
      };
    }
    if (state.pending_rent !== null) {
      return {
        accepted: false,
        reason: "rent_payment_required"
      };
    }
    if (state.pending_card_resolution !== null) {
      return {
        accepted: false,
        reason: "card_resolution_required"
      };
    }

    const space = spaceAt(active_player.position, state.raw_eva_scale_micro);
    if (space?.kind !== "special_property") {
      return {
        accepted: false,
        reason: "space_not_special_property"
      };
    }
    if (ownerForSpecialProperty(state, space.space_id) !== undefined) {
      return {
        accepted: false,
        reason: "special_property_already_owned"
      };
    }

    const price_eva = space.purchase_price_eva ?? 0;
    const price_micro = space.purchase_price_micro ?? 0;
    if (active_player.eva_balance_micro < price_micro) {
      return {
        accepted: false,
        reason: "insufficient_eva"
      };
    }
    assertDefined(space.special_property_id, "special property id");

    const ownership: EvanopolisSpecialPropertyOwnership = {
      space_id: space.space_id,
      owner_player_id: active_player.player_id
    };
    const distribution = distributePurchasePayment(price_micro);

    return {
      accepted: true,
      state: {
        ...state,
        players: debitPlayer(state.players, active_player.player_id, price_micro),
        ...balancesAfterPurchasePayment(state, distribution),
        special_property_ownership: [...state.special_property_ownership, ownership]
      },
      events: [
        {
          type: "special_property_purchased",
          player_id: active_player.player_id,
          space_id: space.space_id,
          special_property_id: space.special_property_id,
          price_eva,
          price_micro
        },
        purchasePaymentDistributedEvent(state, distribution, "special_property_purchase", active_player.player_id, space.space_id)
      ]
    };
  }

  private handlePayRent(
    state: EvanopolisMatchState,
    command: CommandEnvelope
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const active_player = state.players[state.active_player_index];
    if (active_player === undefined || command.player_id !== active_player.player_id) {
      return {
        accepted: false,
        reason: "not_active_player"
      };
    }
    if (active_player.status !== "active") {
      return {
        accepted: false,
        reason: "player_game_over"
      };
    }
    if (!state.has_rolled_current_turn) {
      return {
        accepted: false,
        reason: "roll_required"
      };
    }
    if (state.pending_rent === null || state.pending_rent.payer_player_id !== active_player.player_id) {
      return {
        accepted: false,
        reason: "rent_not_due"
      };
    }
    if (state.pending_card_resolution !== null) {
      return {
        accepted: false,
        reason: "card_resolution_required"
      };
    }

    const paid_rent = state.pending_rent;
    if (active_player.eva_balance_micro < paid_rent.rent_micro) {
      return {
        accepted: false,
        reason: "insufficient_eva"
      };
    }

    return this.payPendingRent(state, active_player);
  }

  private payPendingRent(
    state: EvanopolisMatchState,
    active_player: EvanopolisPlayerState
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const paid_rent = state.pending_rent;
    assertDefined(paid_rent, "pending rent");

    return {
      accepted: true,
      state: {
        ...state,
        players: transferBetweenPlayers(
          state.players,
          paid_rent.payer_player_id,
          paid_rent.owner_player_id,
          paid_rent.rent_micro
        ),
        pending_rent: null
      },
      events: [
        {
          type: "rent_paid",
          payer_player_id: paid_rent.payer_player_id,
          owner_player_id: paid_rent.owner_player_id,
          space_id: paid_rent.space_id,
          rent_eva: paid_rent.rent_eva,
          rent_micro: paid_rent.rent_micro
        }
      ]
    };
  }

  private handleOrderDevelopment(
    state: EvanopolisMatchState,
    command: CommandEnvelope,
    context: MatchContext
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const player = state.players.find((candidate) => candidate.player_id === command.player_id);
    if (player === undefined) {
      return {
        accepted: false,
        reason: "invalid_player_id"
      };
    }
    if (player.status !== "active") {
      return {
        accepted: false,
        reason: "player_game_over"
      };
    }
    const active_player = state.players[state.active_player_index];
    if (active_player?.player_id === player.player_id) {
      return {
        accepted: false,
        reason: "development_only_between_turns"
      };
    }
    const space_id = command.payload.space_id;
    if (typeof space_id !== "string" || space_id.trim() === "") {
      return {
        accepted: false,
        reason: "invalid_payload"
      };
    }

    const space = spaceById(space_id, state.raw_eva_scale_micro);
    if (space?.kind !== "terrain") {
      return {
        accepted: false,
        reason: "space_not_terrain"
      };
    }
    if (ownerForSpace(state, space.space_id) !== player.player_id) {
      return {
        accepted: false,
        reason: "property_not_owned"
      };
    }
    if (pendingDevelopmentOrderCount(state.development_orders, player.player_id)
      >= MaxPendingDevelopmentOrdersPerPlayer) {
      return {
        accepted: false,
        reason: "development_order_limit_reached"
      };
    }
    const eligible_terrain_count = developmentEligibleTerrainCount(
      state.terrain_ownership,
      state.terrain_developments,
      state.development_orders,
      player.player_id,
      state.raw_eva_scale_micro
    );
    if (
      hasPendingDevelopmentOrderForSpace(state.development_orders, player.player_id, space.space_id)
      && eligible_terrain_count > 1
    ) {
      return {
        accepted: false,
        reason: "development_order_already_pending"
      };
    }

    const next_order = nextDevelopmentOrderForSpace(
      state.terrain_developments,
      state.development_orders,
      player.player_id,
      space
    );
    if (next_order === null) {
      return {
        accepted: false,
        reason: "development_maxed"
      };
    }
    if (player.eva_balance_micro < next_order.price_micro) {
      return {
        accepted: false,
        reason: "insufficient_eva"
      };
    }

    const order: EvanopolisDevelopmentOrder = {
      order_id: `order_${state.next_development_order_index}`,
      player_id: player.player_id,
      space_id: space.space_id,
      development_kind: next_order.development_kind,
      price_eva: next_order.price_eva,
      price_micro: next_order.price_micro,
      target_level: next_order.target_level,
      created_revision: context.revision + 1
    };
    const commissions = importerCommissionsForOrder(state, order.price_micro);
    const commission_total_micro = commissions.reduce(
      (total, commission) => total + commission.amount_micro,
      0
    );
    const bank_payment_micro = order.price_micro - commission_total_micro;
    const distribution = distributePurchasePayment(bank_payment_micro);

    return {
      accepted: true,
      state: {
        ...state,
        players: applyImporterCommissions(
          debitPlayer(state.players, player.player_id, order.price_micro),
          commissions
        ),
        ...balancesAfterPurchasePayment(state, distribution),
        development_orders: [...state.development_orders, order],
        next_development_order_index: state.next_development_order_index + 1
      },
      events: [
        {
          type: "development_ordered",
          player_id: order.player_id,
          order_id: order.order_id,
          space_id: order.space_id,
          development_kind: order.development_kind,
          price_eva: order.price_eva,
          price_micro: order.price_micro,
          target_level: order.target_level
        },
        ...commissions.map((commission) => ({
          type: "special_property_commission_collected",
          player_id: commission.owner_player_id,
          source_player_id: order.player_id,
          order_id: order.order_id,
          space_id: order.space_id,
          amount_eva: commission.amount_eva,
          amount_micro: commission.amount_micro,
          commission_rate: commission.rate
        })),
        purchasePaymentDistributedEvent(state, distribution, "development_order", player.player_id, order.order_id)
      ]
    };
  }

  private handleResolveInsolvency(
    state: EvanopolisMatchState,
    command: CommandEnvelope
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const active_player = state.players[state.active_player_index];
    if (active_player === undefined || command.player_id !== active_player.player_id) {
      return {
        accepted: false,
        reason: "not_active_player"
      };
    }
    if (active_player.status !== "active") {
      return {
        accepted: false,
        reason: "player_game_over"
      };
    }
    if (!state.has_rolled_current_turn) {
      return {
        accepted: false,
        reason: "roll_required"
      };
    }
    if (state.pending_card_resolution !== null) {
      return this.resolvePendingCardInsolvency(state, active_player);
    }
    if (state.pending_rent === null || state.pending_rent.payer_player_id !== active_player.player_id) {
      return {
        accepted: false,
        reason: "rent_not_due"
      };
    }

    const unpaid_rent = state.pending_rent;
    if (active_player.eva_balance_micro >= unpaid_rent.rent_micro) {
      return {
        accepted: false,
        reason: "rent_can_be_paid"
      };
    }

    return this.resolvePendingRentInsolvency(state, active_player);
  }

  private resolvePendingRentInsolvency(
    state: EvanopolisMatchState,
    active_player: EvanopolisPlayerState
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const unpaid_rent = state.pending_rent;
    assertDefined(unpaid_rent, "pending rent");

    const liquidation = emergencyLiquidationForObligation(
      state,
      active_player.player_id,
      unpaid_rent.rent_micro
    );
    if (liquidation.solvent) {
      const payment = this.payPendingRent(liquidation.state, active_player);
      if (!payment.accepted) {
        return payment;
      }
      return {
        accepted: true,
        state: payment.state,
        events: liquidationPaymentEvents(liquidation.events, payment.events ?? [])
      };
    }

    const transferred_balance_eva = active_player.eva_balance;
    const transferred_balance_micro = active_player.eva_balance_micro;
    const transferred_space_ids = state.terrain_ownership
      .filter((ownership) => ownership.owner_player_id === active_player.player_id)
      .map((ownership) => ownership.space_id);
    const transferred_special_property_space_ids = state.special_property_ownership
      .filter((ownership) => ownership.owner_player_id === active_player.player_id)
      .map((ownership) => ownership.space_id);
    const transferred_development_space_ids = state.terrain_developments
      .filter((development) => transferred_space_ids.includes(development.space_id))
      .map((development) => development.space_id);
    const transferred_order_ids = state.development_orders
      .filter((order) => (
        order.player_id === active_player.player_id
        && transferred_space_ids.includes(order.space_id)
      ))
      .map((order) => order.order_id);
    const players = transferGameOverAssets(
      state.players,
      active_player.player_id,
      unpaid_rent.owner_player_id,
      transferred_balance_micro
    );
    const next_player_index = nextActivePlayerIndex(players, state.active_player_index);
    const terrain_ownership = transferTerrainOwnership(
      state.terrain_ownership,
      active_player.player_id,
      unpaid_rent.owner_player_id
    );
    const special_property_ownership = transferSpecialPropertyOwnership(
      state.special_property_ownership,
      active_player.player_id,
      unpaid_rent.owner_player_id
    );
    const transferred_space_id_set = new Set(transferred_space_ids);
    const transferred_development_orders = transferPendingOrdersToCreditor(
      state.development_orders,
      active_player.player_id,
      unpaid_rent.owner_player_id,
      transferred_space_id_set
    );
    const delivery = deliverDevelopmentOrdersForPlayer(
      terrain_ownership,
      state.terrain_developments,
      transferred_development_orders,
      players[next_player_index]?.player_id ?? "",
      state.raw_eva_scale_micro
    );
    const delivered_players = applyDevelopmentRefunds(players, delivery.refunds);
    const next_player = delivered_players[next_player_index];
    const active_players = activePlayers(delivered_players);
    const winner_player_id = active_players.length === 1
      ? active_players[0]?.player_id ?? ""
      : "";
    const elimination_order = appendEliminatedPlayer(state.elimination_order, active_player.player_id);
    const final_settlement = active_players.length === 1
      ? createFinalSettlement(state.match_id, delivered_players, elimination_order, {
        locked_final_prize_fund_micro: state.final_prize_fund_micro,
        remaining_bank_reserve_micro: state.bank_reserve_micro,
        unawarded_jackpot_micro: state.jackpot_balance_micro,
        referral_balance_micro: state.referral_balance_micro,
        burned_eva_micro: state.burned_eva_micro
      })
      : null;
    const events: MatchEvent[] = [
      {
        type: "player_eliminated",
        player_id: active_player.player_id,
        creditor_player_id: unpaid_rent.owner_player_id,
        reason: "insufficient_rent",
        space_id: unpaid_rent.space_id,
        unpaid_rent_eva: unpaid_rent.rent_eva,
        unpaid_rent_micro: unpaid_rent.rent_micro,
        transferred_balance_eva,
        transferred_balance_micro,
        transferred_space_ids,
        transferred_special_property_space_ids,
        transferred_development_space_ids,
        transferred_order_ids,
        next_player_id: next_player?.player_id ?? ""
      }
    ];
    events.push(...delivery.events);
    if (final_settlement !== null) {
      events.push(...finalSettlementEvents(final_settlement));
      events.push({
        type: "game_ended",
        winner_player_id,
        reason: "last_player_standing"
      });
    }

    return {
      accepted: true,
      state: {
        ...state,
        active_player_index: next_player_index,
        has_rolled_current_turn: false,
        players: delivered_players,
        jackpot_balance_micro: final_settlement === null ? state.jackpot_balance_micro : 0,
        bank_reserve_micro: final_settlement === null ? state.bank_reserve_micro : 0,
        final_prize_fund_micro: final_settlement === null ? state.final_prize_fund_micro : 0,
        elimination_order,
        final_settlement,
        terrain_ownership,
        special_property_ownership,
        terrain_developments: delivery.terrain_developments,
        development_orders: delivery.development_orders,
        pending_rent: null,
        pending_card_resolution: null
      },
      events
    };
  }

  private resolvePendingCardInsolvency(
    state: EvanopolisMatchState,
    active_player: EvanopolisPlayerState
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const pending_card = state.pending_card_resolution;
    assertDefined(pending_card, "pending card resolution");
    if (pending_card.player_id !== active_player.player_id) {
      return {
        accepted: false,
        reason: "card_not_pending_for_player"
      };
    }
    if (canAffordCardEffect(active_player, pending_card)) {
      return {
        accepted: false,
        reason: "card_can_be_resolved"
      };
    }

    const obligation_micro = Math.abs(pending_card.effect.amount_micro);
    const liquidation = emergencyLiquidationForObligation(
      state,
      active_player.player_id,
      obligation_micro
    );
    if (liquidation.solvent) {
      const payment = this.resolvePendingCard(liquidation.state, active_player);
      if (!payment.accepted) {
        return payment;
      }
      return {
        accepted: true,
        state: payment.state,
        events: liquidationPaymentEvents(liquidation.events, payment.events ?? [])
      };
    }

    const players = markPlayerGameOver(state.players, active_player.player_id);
    const returned_balance_micro = active_player.eva_balance_micro;
    const returned_terrain_space_ids = state.terrain_ownership
      .filter((ownership) => ownership.owner_player_id === active_player.player_id)
      .map((ownership) => ownership.space_id);
    const returned_special_property_space_ids = state.special_property_ownership
      .filter((ownership) => ownership.owner_player_id === active_player.player_id)
      .map((ownership) => ownership.space_id);
    const returned_development_space_ids = state.terrain_developments
      .filter((development) => returned_terrain_space_ids.includes(development.space_id))
      .map((development) => development.space_id);
    const cancelled_order_ids = state.development_orders
      .filter((order) => order.player_id === active_player.player_id)
      .map((order) => order.order_id);
    const cleared_assets = clearBankruptPlayerAssets(state, active_player.player_id);
    const next_player_index = nextActivePlayerIndex(players, state.active_player_index);
    const delivery = deliverDevelopmentOrdersForPlayer(
      cleared_assets.terrain_ownership,
      cleared_assets.terrain_developments,
      cleared_assets.development_orders,
      players[next_player_index]?.player_id ?? "",
      state.raw_eva_scale_micro
    );
    const delivered_players = applyDevelopmentRefunds(players, delivery.refunds);
    const next_player = delivered_players[next_player_index];
    const active_players = activePlayers(delivered_players);
    const winner_player_id = active_players.length === 1
      ? active_players[0]?.player_id ?? ""
      : "";
    const elimination_order = appendEliminatedPlayer(state.elimination_order, active_player.player_id);
    const bank_reserve_after_return_micro = state.bank_reserve_micro + returned_balance_micro;
    const final_settlement = active_players.length === 1
      ? createFinalSettlement(state.match_id, delivered_players, elimination_order, {
        locked_final_prize_fund_micro: state.final_prize_fund_micro,
        remaining_bank_reserve_micro: bank_reserve_after_return_micro,
        unawarded_jackpot_micro: state.jackpot_balance_micro,
        referral_balance_micro: state.referral_balance_micro,
        burned_eva_micro: state.burned_eva_micro
      })
      : null;
    const events: MatchEvent[] = [
      {
        type: "player_eliminated",
        player_id: active_player.player_id,
        reason: "insufficient_card_eva",
        space_id: pending_card.space_id,
        deck_id: pending_card.deck_id,
        card_id: pending_card.card_id,
        amount_eva: pending_card.effect.amount_eva,
        amount_micro: pending_card.effect.amount_micro,
        returned_balance_micro,
        returned_terrain_space_ids,
        returned_special_property_space_ids,
        returned_development_space_ids,
        cancelled_order_ids,
        next_player_id: next_player?.player_id ?? ""
      }
    ];
    events.push(...delivery.events);
    if (final_settlement !== null) {
      events.push(...finalSettlementEvents(final_settlement));
      events.push({
        type: "game_ended",
        winner_player_id,
        reason: "last_player_standing"
      });
    }

    return {
      accepted: true,
      state: {
        ...state,
        active_player_index: next_player_index,
        has_rolled_current_turn: false,
        players: delivered_players,
        jackpot_balance_micro: final_settlement === null ? state.jackpot_balance_micro : 0,
        final_prize_fund_micro: final_settlement === null ? state.final_prize_fund_micro : 0,
        bank_reserve_micro: final_settlement === null ? bank_reserve_after_return_micro : 0,
        elimination_order,
        final_settlement,
        terrain_ownership: cleared_assets.terrain_ownership,
        special_property_ownership: cleared_assets.special_property_ownership,
        terrain_developments: delivery.terrain_developments,
        development_orders: delivery.development_orders,
        pending_card_resolution: null
      },
      events
    };
  }

  private handleResolveCard(
    state: EvanopolisMatchState,
    command: CommandEnvelope
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const active_player = state.players[state.active_player_index];
    if (active_player === undefined || command.player_id !== active_player.player_id) {
      return {
        accepted: false,
        reason: "not_active_player"
      };
    }
    if (active_player.status !== "active") {
      return {
        accepted: false,
        reason: "player_game_over"
      };
    }
    if (!state.has_rolled_current_turn) {
      return {
        accepted: false,
        reason: "roll_required"
      };
    }
    if (state.pending_rent !== null) {
      return {
        accepted: false,
        reason: "rent_payment_required"
      };
    }
    if (state.pending_card_resolution === null) {
      return {
        accepted: false,
        reason: "card_not_pending"
      };
    }
    if (state.pending_card_resolution.player_id !== active_player.player_id) {
      return {
        accepted: false,
        reason: "card_not_pending_for_player"
      };
    }

    const pending_card = state.pending_card_resolution;
    if (!canAffordCardEffect(active_player, pending_card)) {
      return {
        accepted: false,
        reason: "insufficient_eva"
      };
    }

    return this.resolvePendingCard(state, active_player);
  }

  private resolvePendingCard(
    state: EvanopolisMatchState,
    active_player: EvanopolisPlayerState
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const pending_card = state.pending_card_resolution;
    assertDefined(pending_card, "pending card resolution");

    const nominal_amount_micro = pending_card.effect.type === "eva_delta"
      ? pending_card.effect.amount_micro
      : 0;
    const reward_payout = payRewardFromBank(
      Math.max(0, nominal_amount_micro),
      state.bank_reserve_micro
    );
    const actual_amount_micro = nominal_amount_micro > 0
      ? reward_payout.actual_amount_micro
      : nominal_amount_micro;
    const resolved_card = pending_card.effect.type === "eva_delta"
      ? {
        ...pending_card,
        effect: {
          ...pending_card.effect,
          amount_eva: Number(formatEvaMicro(actual_amount_micro)),
          amount_micro: actual_amount_micro
        }
      }
      : pending_card;
    const players = applyCardEffect(state.players, resolved_card);
    const bank_payment_micro = nominal_amount_micro < 0 ? Math.abs(actual_amount_micro) : 0;
    return {
      accepted: true,
      state: {
        ...state,
        players,
        bank_reserve_micro: reward_payout.bank_reserve_micro + bank_payment_micro,
        pending_card_resolution: null
      },
      events: [
        {
          type: "card_resolved",
          player_id: pending_card.player_id,
          space_id: pending_card.space_id,
          deck_id: pending_card.deck_id,
          card_id: pending_card.card_id,
          effect_type: pending_card.effect.type,
          amount_eva: Number(formatEvaMicro(actual_amount_micro)),
          amount_micro: actual_amount_micro,
          ...(nominal_amount_micro > 0
            ? {
              nominal_amount_micro,
              bank_reserve_after_micro: reward_payout.bank_reserve_micro
            }
            : {})
        },
        ...(bank_payment_micro === 0
          ? []
          : [{
            type: "bank_reserve_replenished",
            source_type: "negative_card",
            source_player_id: active_player.player_id,
            source_id: pending_card.card_id,
            amount_micro: bank_payment_micro,
            bank_reserve_micro: state.bank_reserve_micro + bank_payment_micro
          }])
      ]
    };
  }

  private handleEndTurn(
    state: EvanopolisMatchState,
    command: CommandEnvelope
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const active_player = state.players[state.active_player_index];
    if (active_player === undefined || command.player_id !== active_player.player_id) {
      return {
        accepted: false,
        reason: "not_active_player"
      };
    }
    if (active_player.status !== "active") {
      return {
        accepted: false,
        reason: "player_game_over"
      };
    }
    const active_player_is_jailed = isPlayerJailed(state, active_player.player_id);
    if (!state.has_rolled_current_turn && !active_player_is_jailed) {
      return {
        accepted: false,
        reason: "roll_required"
      };
    }
    if (state.pending_rent !== null) {
      return {
        accepted: false,
        reason: "rent_payment_required"
      };
    }
    if (state.pending_card_resolution !== null) {
      return {
        accepted: false,
        reason: "card_resolution_required"
      };
    }

    return this.advanceTurn(state, false);
  }

  private advanceTurn(
    state: EvanopolisMatchState,
    timed_out: boolean
  ): RulesCommandOutcome<EvanopolisMatchState> {
    const active_player = state.players[state.active_player_index];
    if (active_player === undefined) {
      return { accepted: false, reason: "active_player_missing" };
    }

    const active_player_is_jailed = isPlayerJailed(state, active_player.player_id);
    const active_player_serves_jail_sentence = active_player_is_jailed && !state.has_rolled_current_turn;
    const next_player_index = nextActivePlayerIndex(state.players, state.active_player_index);
    const delivery = deliverDevelopmentOrdersForPlayer(
      state.terrain_ownership,
      state.terrain_developments,
      state.development_orders,
      state.players[next_player_index]?.player_id ?? "",
      state.raw_eva_scale_micro
    );
    const delivered_players = applyDevelopmentRefunds(state.players, delivery.refunds);
    const next_player = delivered_players[next_player_index];
    const served_sentence_events: MatchEvent[] = active_player_serves_jail_sentence
      ? [
        {
          type: "jail_sentence_served",
          player_id: active_player.player_id,
          space_id: "jail"
        }
      ]
      : [];
    const event: MatchEvent = {
      type: "turn_ended",
      player_id: active_player.player_id,
      next_player_id: next_player?.player_id ?? "",
      ...(timed_out ? { reason: "turn_timeout" } : {})
    };

    return {
      accepted: true,
      state: {
        ...state,
        active_player_index: next_player_index,
        has_rolled_current_turn: false,
        players: delivered_players,
        terrain_developments: delivery.terrain_developments,
        development_orders: delivery.development_orders,
        jailed_player_ids: active_player_serves_jail_sentence
          ? removeJailedPlayer(state, active_player.player_id)
          : state.jailed_player_ids
      },
      events: [...served_sentence_events, event, ...delivery.events]
    };
  }

}

function commitRandomSeed(random_seed: string): string {
  return createHash("sha256").update(random_seed, "utf8").digest("hex");
}

function appendEliminatedPlayer(
  elimination_order: readonly string[],
  player_id: string
): readonly string[] {
  if (elimination_order.includes(player_id)) {
    throw new Error(`Player already recorded as eliminated: ${player_id}`);
  }
  return [...elimination_order, player_id];
}

function finalSettlementEvents(settlement: EvanopolisFinalSettlement): MatchEvent[] {
  const events: MatchEvent[] = [];
  if (settlement.unawarded_jackpot_micro > 0) {
    events.push({
      type: "jackpot_transferred_to_final_prize_fund",
      amount_micro: settlement.unawarded_jackpot_micro,
      amount_eva: Number(formatEvaMicro(settlement.unawarded_jackpot_micro)),
      jackpot_balance_after_micro: 0,
      final_prize_fund_after_micro: settlement.locked_final_prize_fund_micro
        + settlement.unawarded_jackpot_micro,
      reason: "match_ended"
    });
  }
  events.push({
    type: "final_prizes_settled",
    match_id: settlement.match_id,
    reason: settlement.reason,
    player_count: settlement.player_count,
    locked_final_prize_fund_micro: settlement.locked_final_prize_fund_micro,
    remaining_bank_reserve_micro: settlement.remaining_bank_reserve_micro,
    unawarded_jackpot_micro: settlement.unawarded_jackpot_micro,
    total_final_prize_fund_micro: settlement.total_final_prize_fund_micro,
    total_final_prize_fund_eva: settlement.total_final_prize_fund_eva,
    referral_balance_micro: settlement.referral_balance_micro,
    burned_eva_micro: settlement.burned_eva_micro,
    standings: settlement.standings.map((standing) => ({ ...standing }))
  });
  return events;
}

function liquidationPaymentEvents(
  liquidation_events: readonly MatchEvent[],
  payment_events: readonly MatchEvent[]
): MatchEvent[] {
  const summary_events = liquidation_events.filter(
    (event) => event.type === "emergency_liquidation_completed"
  );
  const detail_events = liquidation_events.filter(
    (event) => event.type !== "emergency_liquidation_completed"
  );
  return [...detail_events, ...payment_events, ...summary_events];
}

function withLiquidationSummaryLast(events: readonly MatchEvent[]): MatchEvent[] {
  const summary_events = events.filter(
    (event) => event.type === "emergency_liquidation_completed"
  );
  const preceding_events = events.filter(
    (event) => event.type !== "emergency_liquidation_completed"
  );
  return [...preceding_events, ...summary_events];
}

function balancesAfterPurchasePayment(
  state: EvanopolisMatchState,
  distribution: PurchasePaymentDistribution
): Pick<
  EvanopolisMatchState,
  "referral_balance_micro" | "burned_eva_micro" | "jackpot_balance_micro" | "final_prize_fund_micro"
> {
  return {
    referral_balance_micro: state.referral_balance_micro + distribution.referral_amount_micro,
    burned_eva_micro: state.burned_eva_micro + distribution.burn_amount_micro,
    jackpot_balance_micro: state.jackpot_balance_micro + distribution.jackpot_amount_micro,
    final_prize_fund_micro: state.final_prize_fund_micro + distribution.final_prize_fund_amount_micro
  };
}

function purchasePaymentDistributedEvent(
  state: EvanopolisMatchState,
  distribution: PurchasePaymentDistribution,
  source_type: string,
  source_player_id: string,
  source_id: string
): MatchEvent {
  const balances = balancesAfterPurchasePayment(state, distribution);
  return {
    type: "purchase_payment_distributed",
    source_type,
    source_player_id,
    source_id,
    ...distribution,
    ...balances
  };
}

function parseInitialEntryFeeTier(value: unknown): EvanopolisEntryFeeTier {
  if (value === undefined) {
    return "average";
  }
  if (value === "cheap" || value === "average" || value === "deluxe" || value === "custom") {
    return value;
  }
  throw new Error(`Invalid initial entry fee tier: ${String(value)}`);
}

