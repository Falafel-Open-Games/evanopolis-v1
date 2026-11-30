import type { MatchEvent } from "../multiplayer-core/types.js";
import { buildEvanopolisBoardV1 } from "./board-v1.js";
import type {
  EvanopolisDevelopmentOrder,
  EvanopolisTerrainDevelopment,
  EvanopolisTerrainOwnership
} from "./development-orders.js";
import type {
  EvanopolisMatchState,
  EvanopolisSpecialPropertyOwnership
} from "./evanopolis-state.js";
import { formatEvaMicro } from "./eva-money.js";
import { creditPlayer } from "./player-ledger.js";

export interface EmergencyLiquidationResult {
  readonly solvent: boolean;
  readonly state: EvanopolisMatchState;
  readonly events: readonly MatchEvent[];
}

export function canEmergencyLiquidationCover(
  state: EvanopolisMatchState,
  player_id: string,
  obligation_micro: number
): boolean {
  const player = state.players.find((candidate) => candidate.player_id === player_id);
  if (player === undefined) {
    throw new Error(`Missing liquidation player: ${player_id}`);
  }
  if (player.eva_balance_micro >= obligation_micro) {
    return true;
  }
  const complete_liquidation = liquidateUntil(state, player_id, Number.MAX_SAFE_INTEGER);
  return playerBalance(complete_liquidation.state, player_id) >= obligation_micro;
}

export function emergencyLiquidationForObligation(
  state: EvanopolisMatchState,
  player_id: string,
  obligation_micro: number
): EmergencyLiquidationResult {
  const player = state.players.find((candidate) => candidate.player_id === player_id);
  if (player === undefined) {
    throw new Error(`Missing liquidation player: ${player_id}`);
  }
  if (!Number.isSafeInteger(obligation_micro) || obligation_micro < 0) {
    throw new Error(`Invalid liquidation obligation: ${obligation_micro}`);
  }
  if (player.eva_balance_micro >= obligation_micro) {
    return { solvent: true, state, events: [] };
  }

  if (!canEmergencyLiquidationCover(state, player_id, obligation_micro)) {
    return { solvent: false, state, events: [] };
  }

  const required_liquidation = liquidateUntil(state, player_id, obligation_micro);
  const liquidated_assets = required_liquidation.events.filter(
    (event) => event.type === "asset_liquidated"
  );
  const development_count = liquidated_assets.filter((event) => (
    event.asset_type === "pending_development"
    || event.asset_type === "machine_lot"
    || event.asset_type === "container"
  )).length;
  const property_count = liquidated_assets.filter((event) => (
    event.asset_type === "terrain" || event.asset_type === "special_property"
  )).length;
  const credited_micro = liquidated_assets.reduce(
    (total, event) => total + Number(event.credited_micro),
    0
  );
  const forfeited_micro = liquidated_assets.reduce(
    (total, event) => total + Number(event.forfeited_micro),
    0
  );
  return {
    solvent: true,
    state: required_liquidation.state,
    events: [
      ...required_liquidation.events,
      {
        type: "emergency_liquidation_completed",
        player_id,
        obligation_eva: Number(formatEvaMicro(obligation_micro)),
        obligation_micro,
        credited_eva: Number(formatEvaMicro(credited_micro)),
        credited_micro,
        forfeited_eva: Number(formatEvaMicro(forfeited_micro)),
        forfeited_micro,
        development_count,
        property_count,
        assets_liquidated_count: liquidated_assets.length
      }
    ]
  };
}

function liquidateUntil(
  initial_state: EvanopolisMatchState,
  player_id: string,
  target_balance_micro: number
): { readonly state: EvanopolisMatchState; readonly events: readonly MatchEvent[] } {
  let state = initial_state;
  const events: MatchEvent[] = [];
  const board = buildEvanopolisBoardV1(state.raw_eva_scale_micro);
  const board_index = new Map(board.map((space) => [space.space_id, space.index]));

  const pending_orders = state.development_orders
    .filter((order) => order.player_id === player_id)
    .slice()
    .sort((left, right) => (
      (board_index.get(left.space_id) ?? Number.MAX_SAFE_INTEGER)
        - (board_index.get(right.space_id) ?? Number.MAX_SAFE_INTEGER)
      || right.target_level - left.target_level
      || right.order_id.localeCompare(left.order_id)
    ));
  for (const order of pending_orders) {
    if (playerBalance(state, player_id) >= target_balance_micro) {
      return { state, events };
    }
    const settlement = settleLiquidationValue(state, player_id, target_balance_micro, order.price_micro);
    state = {
      ...settlement.state,
      development_orders: state.development_orders.filter(
        (candidate) => candidate.order_id !== order.order_id
      )
    };
    events.push(liquidationEvent(player_id, "pending_development", order.price_micro, settlement, {
      order_id: order.order_id,
      space_id: order.space_id,
      target_level: order.target_level
    }));
  }

  const owned_space_ids = new Set(
    state.terrain_ownership
      .filter((ownership) => ownership.owner_player_id === player_id)
      .map((ownership) => ownership.space_id)
  );
  const developed_space_ids = [...owned_space_ids].sort(
    (left, right) => (board_index.get(left) ?? 0) - (board_index.get(right) ?? 0)
  );
  for (const space_id of developed_space_ids) {
    while ((developmentForSpace(state.terrain_developments, space_id)?.machine_lot_count ?? 0) > 0) {
      if (playerBalance(state, player_id) >= target_balance_micro) {
        return { state, events };
      }
      const space = board.find((candidate) => candidate.space_id === space_id);
      const liquidation_value_micro = halfPrice(space?.machine_lot_price_micro ?? 0);
      const settlement = settleLiquidationValue(
        state,
        player_id,
        target_balance_micro,
        liquidation_value_micro
      );
      const development = developmentForSpace(state.terrain_developments, space_id);
      if (development === undefined) {
        throw new Error(`Missing development during liquidation: ${space_id}`);
      }
      const next_level = development.level - 1;
      state = {
        ...settlement.state,
        terrain_developments: replaceDevelopment(state.terrain_developments, {
          ...development,
          level: next_level,
          machine_lot_count: development.machine_lot_count - 1
        })
      };
      events.push(liquidationEvent(player_id, "machine_lot", liquidation_value_micro, settlement, {
        space_id,
        from_level: development.level,
        to_level: next_level
      }));
    }
  }

  for (const space_id of developed_space_ids) {
    if (playerBalance(state, player_id) >= target_balance_micro) {
      return { state, events };
    }
    const development = developmentForSpace(state.terrain_developments, space_id);
    if (development === undefined || !development.has_container) {
      continue;
    }
    const space = board.find((candidate) => candidate.space_id === space_id);
    const liquidation_value_micro = halfPrice(space?.container_price_micro ?? 0);
    const settlement = settleLiquidationValue(
      state,
      player_id,
      target_balance_micro,
      liquidation_value_micro
    );
    state = {
      ...settlement.state,
      terrain_developments: state.terrain_developments.filter(
        (candidate) => candidate.space_id !== space_id
      )
    };
    events.push(liquidationEvent(player_id, "container", liquidation_value_micro, settlement, { space_id }));
  }

  const terrain_candidates = state.terrain_ownership
    .filter((ownership) => ownership.owner_player_id === player_id)
    .slice()
    .sort((left, right) => {
      const left_space = board.find((space) => space.space_id === left.space_id);
      const right_space = board.find((space) => space.space_id === right.space_id);
      return (left_space?.purchase_price_micro ?? 0) - (right_space?.purchase_price_micro ?? 0)
        || (left_space?.index ?? 0) - (right_space?.index ?? 0);
    });
  for (const ownership of terrain_candidates) {
    if (playerBalance(state, player_id) >= target_balance_micro) {
      return { state, events };
    }
    if (
      developmentForSpace(state.terrain_developments, ownership.space_id) !== undefined
      || state.development_orders.some((order) => order.space_id === ownership.space_id)
    ) {
      throw new Error(`Developed terrain reached liquidation sale: ${ownership.space_id}`);
    }
    const space = board.find((candidate) => candidate.space_id === ownership.space_id);
    const liquidation_value_micro = halfPrice(space?.purchase_price_micro ?? 0);
    const settlement = settleLiquidationValue(
      state,
      player_id,
      target_balance_micro,
      liquidation_value_micro
    );
    state = {
      ...settlement.state,
      terrain_ownership: state.terrain_ownership.filter(
        (candidate) => candidate.space_id !== ownership.space_id
      )
    };
    events.push(liquidationEvent(player_id, "terrain", liquidation_value_micro, settlement, {
      space_id: ownership.space_id
    }));
  }

  const special_candidates = state.special_property_ownership
    .filter((ownership) => ownership.owner_player_id === player_id)
    .slice()
    .sort((left, right) => {
      const left_space = board.find((space) => space.space_id === left.space_id);
      const right_space = board.find((space) => space.space_id === right.space_id);
      return (left_space?.purchase_price_micro ?? 0) - (right_space?.purchase_price_micro ?? 0)
        || (left_space?.index ?? 0) - (right_space?.index ?? 0);
    });
  for (const ownership of special_candidates) {
    if (playerBalance(state, player_id) >= target_balance_micro) {
      return { state, events };
    }
    const space = board.find((candidate) => candidate.space_id === ownership.space_id);
    const liquidation_value_micro = halfPrice(space?.purchase_price_micro ?? 0);
    const settlement = settleLiquidationValue(
      state,
      player_id,
      target_balance_micro,
      liquidation_value_micro
    );
    state = {
      ...settlement.state,
      special_property_ownership: state.special_property_ownership.filter(
        (candidate) => candidate.space_id !== ownership.space_id
      )
    };
    events.push(liquidationEvent(player_id, "special_property", liquidation_value_micro, settlement, {
      space_id: ownership.space_id
    }));
  }

  return { state, events };
}

function playerBalance(state: EvanopolisMatchState, player_id: string): number {
  return state.players.find((player) => player.player_id === player_id)?.eva_balance_micro ?? 0;
}

interface LiquidationSettlement {
  readonly state: EvanopolisMatchState;
  readonly credited_micro: number;
  readonly forfeited_micro: number;
}

function settleLiquidationValue(
  state: EvanopolisMatchState,
  player_id: string,
  target_balance_micro: number,
  liquidation_value_micro: number
): LiquidationSettlement {
  const shortfall_micro = Math.max(0, target_balance_micro - playerBalance(state, player_id));
  const credited_micro = Math.min(
    liquidation_value_micro,
    shortfall_micro,
    state.bank_reserve_micro
  );
  const forfeited_micro = liquidation_value_micro - credited_micro;
  return {
    state: {
      ...state,
      players: creditPlayer(state.players, player_id, credited_micro),
      bank_reserve_micro: state.bank_reserve_micro - credited_micro
    },
    credited_micro,
    forfeited_micro
  };
}

function developmentForSpace(
  developments: readonly EvanopolisTerrainDevelopment[],
  space_id: string
): EvanopolisTerrainDevelopment | undefined {
  return developments.find((development) => development.space_id === space_id);
}

function replaceDevelopment(
  developments: readonly EvanopolisTerrainDevelopment[],
  replacement: EvanopolisTerrainDevelopment
): EvanopolisTerrainDevelopment[] {
  return developments.map((development) => (
    development.space_id === replacement.space_id ? replacement : development
  ));
}

function halfPrice(price_micro: number): number {
  if (!Number.isSafeInteger(price_micro) || price_micro < 0 || price_micro % 2 !== 0) {
    throw new Error(`Invalid liquidation price: ${price_micro}`);
  }
  return price_micro / 2;
}

function liquidationEvent(
  player_id: string,
  asset_type: string,
  liquidation_value_micro: number,
  settlement: LiquidationSettlement,
  details: Record<string, string | number>
): MatchEvent {
  return {
    type: "asset_liquidated",
    player_id,
    asset_type,
    liquidation_value_eva: Number(formatEvaMicro(liquidation_value_micro)),
    liquidation_value_micro,
    credited_eva: Number(formatEvaMicro(settlement.credited_micro)),
    credited_micro: settlement.credited_micro,
    forfeited_eva: Number(formatEvaMicro(settlement.forfeited_micro)),
    forfeited_micro: settlement.forfeited_micro,
    ...details
  };
}

export function transferPendingOrdersToCreditor(
  orders: readonly EvanopolisDevelopmentOrder[],
  eliminated_player_id: string,
  creditor_player_id: string,
  transferred_space_ids: ReadonlySet<string>
): EvanopolisDevelopmentOrder[] {
  return orders.map((order) => (
    order.player_id === eliminated_player_id && transferred_space_ids.has(order.space_id)
      ? { ...order, player_id: creditor_player_id }
      : order
  ));
}

export function clearBankruptPlayerAssets(
  state: EvanopolisMatchState,
  player_id: string
): Pick<
  EvanopolisMatchState,
  "terrain_ownership" | "special_property_ownership" | "terrain_developments" | "development_orders"
> {
  const returned_space_ids = new Set(
    state.terrain_ownership
      .filter((ownership) => ownership.owner_player_id === player_id)
      .map((ownership) => ownership.space_id)
  );
  return {
    terrain_ownership: state.terrain_ownership.filter(
      (ownership: EvanopolisTerrainOwnership) => ownership.owner_player_id !== player_id
    ),
    special_property_ownership: state.special_property_ownership.filter(
      (ownership: EvanopolisSpecialPropertyOwnership) => ownership.owner_player_id !== player_id
    ),
    terrain_developments: state.terrain_developments.filter(
      (development) => !returned_space_ids.has(development.space_id)
    ),
    development_orders: state.development_orders.filter(
      (order) => order.player_id !== player_id && !returned_space_ids.has(order.space_id)
    )
  };
}
