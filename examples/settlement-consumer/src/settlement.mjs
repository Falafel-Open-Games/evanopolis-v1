import { createHash } from "node:crypto";

const TOKEN_ATOMIC_PER_MICRO_EVA = 1_000_000_000_000n;
const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const HASH_PATTERN = /^[0-9a-f]{64}$/;
const TRANSACTION_PATTERN = /^0x[0-9a-fA-F]{64}$/;

export function validateSettlementEnvelope(envelope) {
  requiredObject(envelope, "envelope");
  const evidence = requiredObject(envelope.evidence, "evidence");
  const suppliedHash = requiredString(envelope.evidence_sha256, "evidence_sha256");
  const computedHash = createHash("sha256")
    .update(JSON.stringify(evidence), "utf8")
    .digest("hex");
  if (!HASH_PATTERN.test(suppliedHash) || suppliedHash !== computedHash) {
    throw new Error("settlement_evidence_hash_mismatch");
  }
  if (evidence.schema_version !== 2 || evidence.mode !== "paid_room") {
    throw new Error("unsupported_settlement_evidence");
  }

  const matchId = requiredString(evidence.match_id, "match_id");
  const players = requiredArray(evidence.players, "players");
  const allocations = requiredObject(evidence.allocations, "allocations");
  const admittedBuyIn = requiredMicro(evidence.admitted_buy_in_micro, "admitted_buy_in_micro");
  const gamePool = requiredMicro(evidence.game_pool_micro, "game_pool_micro");
  const admissionReferral = requiredMicro(
    evidence.admission_referral_micro,
    "admission_referral_micro"
  );
  const playersDue = requiredMicro(
    allocations.players_total_due_micro,
    "players_total_due_micro"
  );
  const gameplayReferral = requiredMicro(
    allocations.referral_program_micro,
    "referral_program_micro"
  );
  const burn = requiredMicro(allocations.burn_micro, "burn_micro");
  const gameSettlement = requiredMicro(
    allocations.game_settlement_total_micro,
    "game_settlement_total_micro"
  );
  const externalTotal = requiredMicro(
    allocations.total_external_allocation_micro,
    "total_external_allocation_micro"
  );

  if (
    allocations.conservation_delta_micro !== 0
    || playersDue + gameplayReferral + burn !== gameSettlement
    || gameSettlement !== gamePool
    || gameSettlement + admissionReferral !== externalTotal
    || externalTotal !== admittedBuyIn
  ) {
    throw new Error("settlement_monetary_conservation_mismatch");
  }

  let playerTotal = 0;
  let verifiedGross = 0;
  let verifiedNet = 0;
  let verifiedAdmissionReferral = 0;
  const wallets = new Set();
  for (const [index, value] of players.entries()) {
    const player = requiredObject(value, `players[${index}]`);
    if (player.rank !== index + 1) {
      throw new Error("settlement_ranking_order_mismatch");
    }
    const wallet = requiredAddress(player.wallet_address, `players[${index}].wallet_address`)
      .toLowerCase();
    if (wallets.has(wallet)) {
      throw new Error("settlement_duplicate_wallet");
    }
    wallets.add(wallet);
    const payment = requiredObject(player.payment, `players[${index}].payment`);
    requiredTransaction(payment.tx_hash, `players[${index}].payment.tx_hash`);
    requiredNonnegativeInteger(payment.log_index, `players[${index}].payment.log_index`);
    requiredNonnegativeInteger(payment.block_number, `players[${index}].payment.block_number`);
    requiredAddress(
      payment.potential_referrer,
      `players[${index}].payment.potential_referrer`
    );
    const gross = tokenAtomicToMicro(
      requiredDecimal(payment.amount_token_atomic, `players[${index}].payment.amount_token_atomic`)
    );
    const net = tokenAtomicToMicro(
      requiredDecimal(
        payment.net_amount_token_atomic,
        `players[${index}].payment.net_amount_token_atomic`
      )
    );
    const referral = tokenAtomicToMicro(
      requiredDecimal(
        payment.referral_amount_token_atomic,
        `players[${index}].payment.referral_amount_token_atomic`
      )
    );
    if (gross !== net + referral) {
      throw new Error("settlement_admission_payment_mismatch");
    }
    playerTotal += requiredMicro(player.total_due_micro, `players[${index}].total_due_micro`);
    verifiedGross += gross;
    verifiedNet += net;
    verifiedAdmissionReferral += referral;
  }
  if (
    players.length !== evidence.player_count
    || playerTotal !== playersDue
    || verifiedGross !== admittedBuyIn
    || verifiedNet !== gamePool
    || verifiedAdmissionReferral !== admissionReferral
  ) {
    throw new Error("settlement_admission_reconciliation_mismatch");
  }

  return {
    idempotency_key: `${matchId}:${suppliedHash}`,
    match_id: matchId,
    evidence_sha256: suppliedHash,
    evidence
  };
}

export function buildTransferInstructions(validated, destinations) {
  const instructions = [];
  for (const playerValue of validated.evidence.players) {
    const player = requiredObject(playerValue, "player");
    const amountMicro = requiredMicro(player.total_due_micro, "player.total_due_micro");
    if (amountMicro > 0) {
      instructions.push(transferInstruction(
        validated,
        `player:${player.rank}:${player.wallet_address.toLowerCase()}`,
        "player_settlement",
        player.wallet_address,
        amountMicro
      ));
    }
  }

  const allocations = validated.evidence.allocations;
  appendAllocation(
    instructions,
    validated,
    "gameplay_referral",
    allocations.referral_program_micro,
    destinations.gameplay_referral_address
  );
  appendAllocation(
    instructions,
    validated,
    "burn",
    allocations.burn_micro,
    destinations.burn_address
  );
  return instructions;
}

function appendAllocation(instructions, validated, kind, amount, address) {
  const amountMicro = requiredMicro(amount, `${kind}_micro`);
  if (amountMicro === 0) {
    return;
  }
  requiredAddress(address, `${kind}_address`);
  instructions.push(transferInstruction(validated, kind, kind, address, amountMicro));
}

function transferInstruction(validated, suffix, kind, destination, amountMicro) {
  return {
    idempotency_key: `${validated.idempotency_key}:${suffix}`,
    settlement_idempotency_key: validated.idempotency_key,
    match_id: validated.match_id,
    evidence_sha256: validated.evidence_sha256,
    kind,
    asset: "EVA",
    destination: destination.toLowerCase(),
    amount_micro: amountMicro,
    amount_token_atomic: (BigInt(amountMicro) * TOKEN_ATOMIC_PER_MICRO_EVA).toString()
  };
}

function tokenAtomicToMicro(value) {
  const atomic = BigInt(value);
  if (atomic % TOKEN_ATOMIC_PER_MICRO_EVA !== 0n) {
    throw new Error("settlement_token_amount_not_exact_micro_eva");
  }
  const micro = atomic / TOKEN_ATOMIC_PER_MICRO_EVA;
  if (micro > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("settlement_micro_amount_out_of_range");
  }
  return Number(micro);
}

function requiredObject(value, field) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`invalid_${field}`);
  }
  return value;
}

function requiredArray(value, field) {
  if (!Array.isArray(value)) {
    throw new Error(`invalid_${field}`);
  }
  return value;
}

function requiredString(value, field) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`invalid_${field}`);
  }
  return value;
}

function requiredAddress(value, field) {
  if (typeof value !== "string" || !ADDRESS_PATTERN.test(value)) {
    throw new Error(`invalid_${field}`);
  }
  return value;
}

function requiredTransaction(value, field) {
  if (typeof value !== "string" || !TRANSACTION_PATTERN.test(value)) {
    throw new Error(`invalid_${field}`);
  }
  return value;
}

function requiredNonnegativeInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`invalid_${field}`);
  }
  return value;
}

function requiredDecimal(value, field) {
  if (typeof value !== "string" || !/^[0-9]+$/.test(value)) {
    throw new Error(`invalid_${field}`);
  }
  return value;
}

function requiredMicro(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`invalid_${field}`);
  }
  return value;
}
