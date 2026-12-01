import { createHash } from "node:crypto";
import type { PersistedMatch } from "../multiplayer-core/match-persistence.js";
import type { JsonValue, PlayerSeat } from "../multiplayer-core/types.js";
import type { EvanopolisMatchState } from "./evanopolis-state.js";
import { evaMicroFromTokenAtomic } from "./eva-money.js";

export interface SettlementEvidenceEnvelope {
  readonly evidence_sha256: string;
  readonly evidence: Readonly<Record<string, JsonValue>>;
}

export function buildSettlementEvidence(
  persisted: PersistedMatch<EvanopolisMatchState>
): SettlementEvidenceEnvelope | undefined {
  const settlement = persisted.state.final_settlement;
  if (persisted.phase !== "finished" || settlement === null) {
    return undefined;
  }
  const finalized_revision = persisted.recent_events.findLast(
    (entry) => entry.event.type === "game_ended"
  )?.revision;
  if (finalized_revision === undefined) {
    throw new Error("settlement_evidence_missing_game_ended_revision");
  }

  const players = settlement.standings.map((standing) => {
    const seat = requiredPlayerSeat(persisted.players, standing.player_id);
    const admission = persisted.join_mode === "paid_room" ? requiredPaidAdmission(seat) : undefined;
    return {
      rank: standing.rank,
      player_id: standing.player_id,
      seat_index: seat.seat_index,
      wallet_address: admission?.wallet_address ?? null,
      payment: admission === undefined ? null : {
        tx_hash: admission.payment_tx_hash,
        log_index: admission.payment_log_index,
        block_number: admission.payment_block_number,
        amount_token_atomic: admission.payment_amount_token_atomic,
        net_amount_token_atomic: admission.payment_net_amount_token_atomic,
        referral_amount_token_atomic: (
          BigInt(admission.payment_amount_token_atomic)
          - BigInt(admission.payment_net_amount_token_atomic)
        ).toString(),
        potential_referrer: admission.payment_potential_referrer
      },
      gameplay_balance_micro: standing.gameplay_balance_micro,
      prize_award_micro: standing.prize_award_micro,
      total_due_micro: standing.total_due_micro
    };
  });
  const players_total_due_micro = players.reduce((total, player) => total + player.total_due_micro, 0);
  const game_settlement_total_micro = players_total_due_micro
    + settlement.referral_balance_micro
    + settlement.burned_eva_micro;
  const admitted_buy_in_micro = persisted.state.ticket_micro * settlement.player_count;
  const game_pool_micro = persisted.state.game_pool_micro_per_player * settlement.player_count;
  const admission_referral_micro = persisted.state.admission_referral_micro_per_player
    * settlement.player_count;
  const total_external_allocation_micro = game_settlement_total_micro + admission_referral_micro;
  const paid_amounts = players.flatMap((player) => player.payment === null ? [] : [player.payment]);
  const verified_paid_gross_micro = paid_amounts.reduce(
    (total, payment) => total + evaMicroFromTokenAtomic(payment.amount_token_atomic),
    0
  );
  const verified_paid_net_micro = paid_amounts.reduce(
    (total, payment) => total + evaMicroFromTokenAtomic(payment.net_amount_token_atomic),
    0
  );
  if (
    game_settlement_total_micro !== game_pool_micro
    || total_external_allocation_micro !== admitted_buy_in_micro
    || (
      persisted.join_mode === "paid_room"
      && (
        verified_paid_gross_micro !== admitted_buy_in_micro
        || verified_paid_net_micro !== game_pool_micro
      )
    )
  ) {
    throw new Error("settlement_evidence_conservation_mismatch");
  }

  const evidence: Readonly<Record<string, JsonValue>> = {
    schema_version: 2,
    match_id: persisted.match_id,
    ruleset_id: "evanopolis_v1",
    mode: persisted.join_mode,
    finalized_revision,
    reason: settlement.reason,
    player_count: settlement.player_count,
    ticket_micro: persisted.state.ticket_micro,
    admitted_buy_in_micro,
    admission_referral_micro,
    game_pool_micro,
    randomness: {
      seed_commitment: createHash("sha256").update(persisted.state.random_seed, "utf8").digest("hex"),
      seed_reveal: persisted.state.random_seed,
      dice_roll_count: persisted.state.dice_roll_count,
      jackpot_draw_count: persisted.state.jackpot_draw_count
    },
    players,
    allocations: {
      players_total_due_micro,
      referral_program_micro: settlement.referral_balance_micro,
      burn_micro: settlement.burned_eva_micro,
      game_settlement_total_micro,
      admission_referral_micro,
      total_external_allocation_micro,
      conservation_delta_micro: admitted_buy_in_micro - total_external_allocation_micro
    }
  };
  return {
    evidence_sha256: createHash("sha256").update(JSON.stringify(evidence), "utf8").digest("hex"),
    evidence
  };
}

interface PaidAdmissionEvidence {
  readonly wallet_address: string;
  readonly payment_tx_hash: string;
  readonly payment_log_index: number;
  readonly payment_block_number: number;
  readonly payment_amount_token_atomic: string;
  readonly payment_net_amount_token_atomic: string;
  readonly payment_potential_referrer: string;
}

function requiredPlayerSeat(players: readonly PlayerSeat[], player_id: string): PlayerSeat {
  const seat = players.find((candidate) => candidate.player_id === player_id);
  if (seat === undefined) {
    throw new Error(`settlement_evidence_missing_seat:${player_id}`);
  }
  return seat;
}

function requiredPaidAdmission(seat: PlayerSeat): PaidAdmissionEvidence {
  const evidence = seat.admission_evidence;
  if (
    evidence === undefined
    || typeof evidence.wallet_address !== "string"
    || !/^0x[0-9a-f]{40}$/.test(evidence.wallet_address)
    || typeof evidence.payment_tx_hash !== "string"
    || !/^0x[0-9a-f]{64}$/.test(evidence.payment_tx_hash)
    || typeof evidence.payment_log_index !== "number"
    || !Number.isInteger(evidence.payment_log_index)
    || typeof evidence.payment_block_number !== "number"
    || !Number.isInteger(evidence.payment_block_number)
    || typeof evidence.payment_amount_token_atomic !== "string"
    || !/^[0-9]+$/.test(evidence.payment_amount_token_atomic)
    || typeof evidence.payment_net_amount_token_atomic !== "string"
    || !/^[0-9]+$/.test(evidence.payment_net_amount_token_atomic)
    || evaMicroFromTokenAtomic(evidence.payment_net_amount_token_atomic) <= 0
    || evaMicroFromTokenAtomic(evidence.payment_net_amount_token_atomic)
      > evaMicroFromTokenAtomic(evidence.payment_amount_token_atomic)
    || typeof evidence.payment_potential_referrer !== "string"
    || !/^0x[0-9a-f]{40}$/.test(evidence.payment_potential_referrer)
  ) {
    throw new Error(`settlement_evidence_invalid_admission:${seat.player_id}`);
  }
  return evidence as unknown as PaidAdmissionEvidence;
}
