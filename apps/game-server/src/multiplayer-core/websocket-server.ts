import { createServer } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { MatchRegistry } from "./match-registry.js";
import type {
  CommandEnvelope,
  CommandResult,
  JsonValue,
  RevisionedMatchEvent,
  RulesAdapter,
  RulesInitialStateOptions
} from "./types.js";
import type { MatchSession } from "./match-session.js";
import type { MatchJournalEntry, MatchPersistence, PersistedMatch } from "./match-persistence.js";

interface ClientSession {
  readonly socket: WebSocket;
  readonly connection_id: string;
  client_id: string;
  seat_client_id: string;
  match_id: string | null;
  is_takeover_replaced: boolean;
  awaiting_pong: boolean;
}

type IncomingMessage = {
  readonly type?: unknown;
  readonly match_id?: unknown;
  readonly client_id?: unknown;
  readonly player_id?: unknown;
  readonly seen_revision?: unknown;
  readonly supports_snapshot_current?: unknown;
  readonly payload?: unknown;
  readonly [key: string]: unknown;
};

interface JoinIdentity {
  readonly match_id: string;
  readonly client_id: string;
}

interface SnapshotRequestIdentity extends JoinIdentity {
  readonly seen_revision: number;
}

type MaybePromise<T> = T | Promise<T>;

class MatchPersistenceUnavailableError extends Error {
  constructor(cause: unknown) {
    super("match persistence unavailable", { cause });
  }
}

export interface ParsedJoinConfiguration {
  readonly player_count: number;
  readonly join_mode?: "free_play" | "paid_room";
  readonly seat_client_id?: string;
  readonly seat_index?: number;
  readonly admission_evidence?: Readonly<Record<string, JsonValue>> | undefined;
  readonly initial_state_options?: RulesInitialStateOptions | undefined;
  readonly log_fields?: Record<string, unknown> | undefined;
}

export interface MatchWebSocketServerOptions<State, Snapshot, Definition> {
  readonly service_name: string;
  readonly build_version: string;
  readonly default_player_count: number;
  readonly rules: RulesAdapter<State, Snapshot, Definition>;
  readonly parse_join_configuration: (
    message: IncomingMessage,
    existing_match: MatchSession<State, Snapshot, Definition> | undefined
  ) => MaybePromise<ParsedJoinConfiguration | string>;
  readonly describe_accepted_command?: (
    result: CommandResult<Snapshot>,
    command: CommandEnvelope
  ) => readonly { message: string; fields: Record<string, unknown> }[];
  readonly should_log_events?: boolean | undefined;
  readonly persistence?: MatchPersistence<State> | undefined;
  readonly turn_timeout_ms?: number | undefined;
  readonly heartbeat_interval_ms?: number | undefined;
  readonly settlement_api_token?: string | undefined;
  readonly build_settlement_evidence?: (
    persisted: PersistedMatch<State>
  ) => Readonly<Record<string, JsonValue>> | undefined;
}

let next_connection_index = 1;
const default_heartbeat_interval_ms = 30_000;

export function createMatchWebSocketServer<State, Snapshot, Definition>(
  options: MatchWebSocketServerOptions<State, Snapshot, Definition>
) {
  const registry = new MatchRegistry({
    player_count: options.default_player_count,
    rules: options.rules
  });
  const should_log_events = options.should_log_events ?? true;

  const server = createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/health") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          ok: true,
          service: options.service_name,
          version: options.build_version
        })
      );
      return;
    }

    const settlement_list_url = settlementListUrl(request.method, request.url);
    if (settlement_list_url !== undefined) {
      if (
        options.persistence === undefined
        || options.settlement_api_token === undefined
        || options.settlement_api_token === ""
      ) {
        sendHttpJson(response, 503, { ok: false, reason: "settlement_api_unconfigured" });
        return;
      }
      if (!hasBearerToken(request.headers.authorization, options.settlement_api_token)) {
        response.setHeader("www-authenticate", "Bearer");
        sendHttpJson(response, 401, { ok: false, reason: "unauthorized" });
        return;
      }
      const pagination = settlementPagination(settlement_list_url);
      if (typeof pagination === "string") {
        sendHttpJson(response, 400, { ok: false, reason: pagination });
        return;
      }
      try {
        const page = await options.persistence.listSettlements(pagination.after_cursor, pagination.limit);
        response.setHeader("cache-control", "no-store");
        sendHttpJson(response, 200, {
          schema_version: 1,
          ...page
        });
      } catch {
        sendHttpJson(response, 503, { ok: false, reason: "persistence_unavailable" });
      }
      return;
    }

    const settlement_match_id = settlementMatchId(request.method, request.url);
    if (settlement_match_id !== undefined) {
      if (
        options.persistence === undefined
        || options.build_settlement_evidence === undefined
        || options.settlement_api_token === undefined
        || options.settlement_api_token === ""
      ) {
        sendHttpJson(response, 503, { ok: false, reason: "settlement_api_unconfigured" });
        return;
      }
      if (!hasBearerToken(request.headers.authorization, options.settlement_api_token)) {
        response.setHeader("www-authenticate", "Bearer");
        sendHttpJson(response, 401, { ok: false, reason: "unauthorized" });
        return;
      }
      let persisted: PersistedMatch<State> | undefined;
      try {
        persisted = registry.get(settlement_match_id)?.persistedState()
          ?? await options.persistence.load(settlement_match_id);
      } catch {
        sendHttpJson(response, 503, { ok: false, reason: "persistence_unavailable" });
        return;
      }
      if (persisted === undefined) {
        sendHttpJson(response, 404, { ok: false, reason: "match_not_found" });
        return;
      }
      try {
        const evidence = options.build_settlement_evidence(persisted);
        if (evidence === undefined) {
          sendHttpJson(response, 409, { ok: false, reason: "settlement_not_final" });
          return;
        }
        response.setHeader("cache-control", "no-store");
        sendHttpJson(response, 200, evidence);
      } catch (error: unknown) {
        console.error("settlement evidence unavailable", error);
        sendHttpJson(response, 500, { ok: false, reason: "settlement_evidence_unavailable" });
      }
      return;
    }

    const journal_match_id = journalMatchId(request.method, request.url);
    if (journal_match_id !== undefined) {
      if (
        options.persistence === undefined
        || options.settlement_api_token === undefined
        || options.settlement_api_token === ""
      ) {
        sendHttpJson(response, 503, { ok: false, reason: "journal_api_unconfigured" });
        return;
      }
      if (!hasBearerToken(request.headers.authorization, options.settlement_api_token)) {
        response.setHeader("www-authenticate", "Bearer");
        sendHttpJson(response, 401, { ok: false, reason: "unauthorized" });
        return;
      }
      try {
        const persisted = registry.get(journal_match_id)?.persistedState()
          ?? await options.persistence.load(journal_match_id);
        if (persisted === undefined) {
          sendHttpJson(response, 404, { ok: false, reason: "match_not_found" });
          return;
        }
        const entries = await options.persistence.loadJournal(journal_match_id);
        const journal_is_complete = entries.length === persisted.revision
          && entries.every((entry, index) => entry.revision === index + 1);
        if (!journal_is_complete) {
          sendHttpJson(response, 409, { ok: false, reason: "journal_incomplete" });
          return;
        }
        response.setHeader("cache-control", "no-store");
        sendHttpJson(response, 200, {
          schema_version: 1,
          match_id: journal_match_id,
          mode: persisted.join_mode,
          player_count: persisted.player_count,
          phase: persisted.phase,
          current_revision: persisted.revision,
          entries
        });
      } catch {
        sendHttpJson(response, 503, { ok: false, reason: "persistence_unavailable" });
      }
      return;
    }

    response.writeHead(404, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        ok: false,
        reason: "not_found"
      })
    );
  });

  const web_socket_server = new WebSocketServer({
    noServer: true
  });
  const sessions = new Set<ClientSession>();
  const match_operations = new Map<string, Promise<void>>();
  const turn_timers = new Map<string, NodeJS.Timeout>();
  const turn_timeout_ms = options.turn_timeout_ms ?? 90_000;
  let heartbeat_timer: NodeJS.Timeout | undefined;

  server.on("listening", () => {
    heartbeat_timer = setInterval(() => {
      for (const session of sessions) {
        const { socket } = session;
        if (socket.readyState !== socket.OPEN) {
          continue;
        }
        if (session.awaiting_pong) {
          socket.terminate();
          continue;
        }
        session.awaiting_pong = true;
        socket.ping();
      }
    }, options.heartbeat_interval_ms ?? default_heartbeat_interval_ms);
    heartbeat_timer.unref();
  });

  const enqueueMatchOperation = (match_id: string, task: () => Promise<void>): void => {
    const operation_key = `match:${match_id}`;
    const previous_operation = match_operations.get(operation_key) ?? Promise.resolve();
    const operation = previous_operation.catch(() => undefined).then(task);
    match_operations.set(operation_key, operation);
    operation.catch((error: unknown) => {
      logServerEvent("match operation failed", {
        match_id,
        reason: error instanceof Error ? error.message : String(error)
      }, should_log_events);
    }).finally(() => {
      if (match_operations.get(operation_key) === operation) {
        match_operations.delete(operation_key);
      }
    });
  };

  const scheduleTurnTimeout = (match_id: string): void => {
    const previous_timer = turn_timers.get(match_id);
    if (previous_timer !== undefined) {
      clearTimeout(previous_timer);
      turn_timers.delete(match_id);
    }
    const match = registry.get(match_id);
    const deadline = match?.turnDeadlineAt() ?? null;
    if (match === undefined || deadline === null) {
      return;
    }
    const delay_ms = Math.max(0, Date.parse(deadline) - Date.now());
    const timer = setTimeout(() => {
      turn_timers.delete(match_id);
      enqueueMatchOperation(match_id, async () => {
        const current_match = registry.get(match_id);
        if (current_match === undefined) {
          return;
        }
        const previous_state = current_match.persistedState();
        const actor_player_id = current_match.activePlayerId();
        const result = current_match.applyTurnTimeout(Date.now(), turn_timeout_ms);
        if (result === null || !result.accepted) {
          scheduleTurnTimeout(match_id);
          return;
        }
        await saveMatchOrRestore(
          options.persistence,
          current_match,
          previous_state,
          buildJournalEntry(current_match, options.build_version, "turn_timeout", actor_player_id, {
            type: "turn_timeout"
          }, result.events)
        );
        logServerEvent("turn timed out", {
          match_id,
          revision: current_match.getRevision(),
          events: result.events.map(summarizeRevisionedEvent)
        }, should_log_events);
        sendEventsToMatch(sessions, match_id, result.events);
        sendSnapshotsToMatch(registry, sessions, match_id);
        scheduleTurnTimeout(match_id);
      });
    }, delay_ms);
    timer.unref();
    turn_timers.set(match_id, timer);
  };

  server.on("upgrade", (request, socket, head) => {
    if (request.url !== "/match") {
      socket.destroy();
      return;
    }

    web_socket_server.handleUpgrade(request, socket, head, (web_socket) => {
      web_socket_server.emit("connection", web_socket, request);
    });
  });

  web_socket_server.on("connection", (socket) => {
    const session: ClientSession = {
      socket,
      connection_id: `conn_${next_connection_index}`,
      client_id: "",
      seat_client_id: "",
      match_id: null,
      is_takeover_replaced: false,
      awaiting_pong: false
    };
    next_connection_index += 1;
    sessions.add(session);

    socket.on("pong", () => {
      session.awaiting_pong = false;
    });

    sendJson(socket, {
      type: "connection_ready",
      connection_id: session.connection_id
    });

    socket.on("message", (data) => {
      const operation_key = operationKey(data, session);
      const previous_operation = match_operations.get(operation_key) ?? Promise.resolve();
      const operation = previous_operation.catch(() => undefined).then(() =>
        handleSocketMessage(
          registry,
          sessions,
          session,
          data,
          options,
          should_log_events,
          scheduleTurnTimeout,
          turn_timeout_ms
        )
      );
      match_operations.set(operation_key, operation);
      operation.catch((error: unknown) => {
        logServerEvent(
          "message handling failed",
          {
            reason: error instanceof Error ? error.message : String(error)
          },
          should_log_events
        );
        sendJson(session.socket, {
          type: "command_rejected",
          reason: error instanceof MatchPersistenceUnavailableError
            ? "persistence_unavailable"
            : "internal_server_error"
        });
      }).finally(() => {
        if (match_operations.get(operation_key) === operation) {
          match_operations.delete(operation_key);
        }
      });
    });

    socket.on("close", () => {
      sessions.delete(session);
      if (session.match_id === null || session.seat_client_id === "" || session.is_takeover_replaced) {
        return;
      }

      const match_id = session.match_id;
      enqueueMatchOperation(match_id, async () => {
        const match = registry.get(match_id);
        if (match === undefined) {
          return;
        }
        const previous_state = match.persistedState();
        match.disconnect(session.seat_client_id);
        match.refreshTurnDeadline(Date.now(), turn_timeout_ms);
        await saveMatchOrRestore(options.persistence, match, previous_state);
        sendSnapshotsToMatch(registry, sessions, match_id);
        scheduleTurnTimeout(match_id);
      });
    });
  });

  server.on("close", () => {
    clearInterval(heartbeat_timer);
    for (const timer of turn_timers.values()) {
      clearTimeout(timer);
    }
    turn_timers.clear();
  });

  async function recoverActiveMatches(): Promise<void> {
    const persistence = options.persistence;
    if (persistence === undefined) {
      return;
    }
    for (const persisted of await persistence.loadActiveMatches()) {
      const match = registry.restore(persisted);
      if (match.refreshTurnDeadline(Date.now(), turn_timeout_ms)) {
        await persistence.save(match.persistedState());
        scheduleTurnTimeout(match.match_id);
      }
    }
  }

  return Object.assign(server, { recoverActiveMatches });
}

function settlementMatchId(method: string | undefined, request_url: string | undefined): string | undefined {
  if (method !== "GET" || request_url === undefined) {
    return undefined;
  }
  const pathname = new URL(request_url, "http://evanopolis.local").pathname;
  const match = pathname.match(/^\/v1\/settlements\/([^/]+)$/);
  if (match === null) {
    return undefined;
  }
  try {
    const match_id = decodeURIComponent(match[1]!);
    return match_id === "" ? undefined : match_id;
  } catch {
    return undefined;
  }
}

function settlementListUrl(method: string | undefined, request_url: string | undefined): URL | undefined {
  if (method !== "GET" || request_url === undefined) {
    return undefined;
  }
  const url = new URL(request_url, "http://evanopolis.local");
  return url.pathname === "/v1/settlements" ? url : undefined;
}

function settlementPagination(url: URL): { readonly after_cursor: string; readonly limit: number } | string {
  const after_cursor = url.searchParams.get("after") ?? "0";
  const limit_text = url.searchParams.get("limit") ?? "100";
  if (!/^[0-9]+$/.test(after_cursor) || !/^[0-9]+$/.test(limit_text)) {
    return "invalid_pagination";
  }
  if (BigInt(after_cursor) > 9_223_372_036_854_775_807n) {
    return "invalid_pagination";
  }
  const limit = Number(limit_text);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    return "invalid_pagination";
  }
  return { after_cursor, limit };
}

function journalMatchId(method: string | undefined, request_url: string | undefined): string | undefined {
  if (method !== "GET" || request_url === undefined) {
    return undefined;
  }
  const pathname = new URL(request_url, "http://evanopolis.local").pathname;
  const match = pathname.match(/^\/v1\/matches\/([^/]+)\/journal$/);
  if (match === null) {
    return undefined;
  }
  try {
    const match_id = decodeURIComponent(match[1]!);
    return match_id === "" ? undefined : match_id;
  } catch {
    return undefined;
  }
}

function hasBearerToken(authorization: string | undefined, expected_token: string): boolean {
  if (authorization === undefined || !authorization.startsWith("Bearer ")) {
    return false;
  }
  const received = Buffer.from(authorization.slice("Bearer ".length), "utf8");
  const expected = Buffer.from(expected_token, "utf8");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function sendHttpJson(
  response: import("node:http").ServerResponse,
  status: number,
  body: Readonly<Record<string, unknown>>
): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

async function handleSocketMessage<State, Snapshot, Definition>(
  registry: MatchRegistry<State, Snapshot, Definition>,
  sessions: ReadonlySet<ClientSession>,
  session: ClientSession,
  data: RawData,
  options: MatchWebSocketServerOptions<State, Snapshot, Definition>,
  should_log_events: boolean,
  schedule_turn_timeout: (match_id: string) => void,
  turn_timeout_ms: number
): Promise<void> {
  const parsed_message = parseIncomingMessage(data);
  if (parsed_message === null) {
    sendJson(session.socket, {
      type: "command_rejected",
      reason: "invalid_json"
    });
    return;
  }

  if (parsed_message.type === "join_match") {
    const join_identity = parseJoinIdentity(parsed_message);
    if (typeof join_identity === "string") {
      sendJson(session.socket, {
        type: "command_rejected",
        reason: join_identity
      });
      return;
    }

    const match_id = join_identity.match_id;
    const client_id = join_identity.client_id;
    const existing_match = await loadMatch(registry, options.persistence, match_id);
    const join_configuration = await options.parse_join_configuration(parsed_message, existing_match);
    if (typeof join_configuration === "string") {
      sendJson(session.socket, {
        type: "command_rejected",
        reason: join_configuration
      });
      return;
    }

    const join_mode = join_configuration.join_mode ?? "free_play";
    const seat_client_id = join_configuration.seat_client_id ?? client_id;
    const current_match = registry.get(match_id);
    if (current_match !== undefined && current_match.join_mode !== join_mode) {
      sendJson(session.socket, { type: "command_rejected", reason: "join_mode_mismatch" });
      return;
    }
    if (
      join_mode === "paid_room"
      && current_match !== undefined
      && !current_match.canJoinAsPlayer(seat_client_id, join_configuration.seat_index)
    ) {
      sendJson(session.socket, { type: "command_rejected", reason: "room_full" });
      return;
    }

    const match = registry.getOrCreate(
      match_id,
      join_configuration.player_count,
      join_configuration.initial_state_options,
      join_mode
    );
    const state_before_join = match.persistedState();
    const accepted_join = match.join(
      seat_client_id,
      join_configuration.seat_index,
      join_configuration.admission_evidence
    );
    match.refreshTurnDeadline(Date.now(), turn_timeout_ms);
    const join_journal = match.getRevision() === state_before_join.revision
      ? undefined
      : buildJournalEntry(
        match,
        options.build_version,
        "seat_joined",
        accepted_join.player_id ?? null,
        {
          type: "seat_joined",
          role: accepted_join.role,
          ...(accepted_join.player_id === undefined ? {} : { player_id: accepted_join.player_id }),
          ...(accepted_join.spectator_id === undefined ? {} : { spectator_id: accepted_join.spectator_id })
        },
        []
      );
    if (!await persistMatch(options.persistence, match, state_before_join, session.socket, join_journal)) {
      return;
    }
    closeReplacedClientSessions(sessions, session, match_id, seat_client_id);
    session.match_id = match_id;
    session.client_id = client_id;
    session.seat_client_id = seat_client_id;
    logServerEvent(
      "join accepted",
      {
        match_id,
        client_id,
        player_count: match.player_count,
        ...(join_configuration.log_fields ?? {}),
        role: accepted_join.role,
        player_id: accepted_join.player_id ?? null,
        spectator_id: accepted_join.spectator_id ?? null
      },
      should_log_events
    );
    sendJson(session.socket, {
      type: "join_accepted",
      role: accepted_join.role,
      player_id: accepted_join.player_id ?? null,
      spectator_id: accepted_join.spectator_id ?? null
    });
    sendJson(session.socket, {
      type: "match_definition",
      definition: accepted_join.definition
    });
    sendSnapshotsToMatch(registry, sessions, match_id);
    schedule_turn_timeout(match_id);
    return;
  }

  if (parsed_message.type === "inspect_match") {
    if (typeof parsed_message.match_id !== "string" || parsed_message.match_id.trim() === "") {
      sendJson(session.socket, { type: "command_rejected", reason: "invalid_match_id" });
      return;
    }
    const match = await loadMatch(registry, options.persistence, parsed_message.match_id);
    sendJson(session.socket, {
      type: "match_presence",
      match_id: parsed_message.match_id,
      exists: match !== undefined,
      ...(match === undefined ? {} : match.publicPresence())
    });
    return;
  }

  if (parsed_message.type === "request_snapshot") {
    const snapshot_identity = parseSnapshotRequestIdentity(parsed_message);
    if (typeof snapshot_identity === "string") {
      sendJson(session.socket, { type: "command_rejected", reason: snapshot_identity });
      return;
    }
    if (session.match_id === null || session.client_id === "") {
      sendJson(session.socket, { type: "command_rejected", reason: "client_not_joined" });
      return;
    }
    if (
      session.match_id !== snapshot_identity.match_id
      || session.client_id !== snapshot_identity.client_id
    ) {
      sendJson(session.socket, { type: "command_rejected", reason: "session_command_mismatch" });
      return;
    }
    const match = registry.get(snapshot_identity.match_id);
    if (match === undefined) {
      sendJson(session.socket, { type: "command_rejected", reason: "invalid_match_id" });
      return;
    }
    const request_id = parsed_message.request_id;
    if (request_id !== undefined && (typeof request_id !== "string" || request_id.length === 0 || request_id.length > 64)) {
      sendJson(session.socket, { type: "command_rejected", reason: "invalid_request_id" });
      return;
    }
    if (
      request_id === undefined
      && parsed_message.supports_snapshot_current === true
      && snapshot_identity.seen_revision === match.getRevision()
    ) {
      sendJson(session.socket, {
        type: "snapshot_current",
        revision: match.getRevision()
      });
      return;
    }
    sendJson(session.socket, {
      type: "match_snapshot",
      snapshot: match.snapshotFor(session.seat_client_id),
      ...(request_id === undefined ? {} : { request_id })
    });
    return;
  }

  const command_result = parseCommandMessage(parsed_message);
  if (typeof command_result === "string") {
    logServerEvent(
      "command rejected",
      {
        reason: command_result,
        raw_type: typeof parsed_message.type === "string" ? parsed_message.type : null
      },
      should_log_events
    );
    sendJson(session.socket, {
      type: "command_rejected",
      reason: command_result
    });
    return;
  }

  const command = command_result;
  if (session.match_id === null || session.client_id === "") {
    logServerEvent(
      "command rejected",
      {
        reason: "client_not_joined",
        type: command.type
      },
      should_log_events
    );
    sendJson(session.socket, {
      type: "command_rejected",
      reason: "client_not_joined"
    });
    return;
  }
  if (session.match_id !== command.match_id || session.client_id !== command.client_id) {
    logServerEvent(
      "command rejected",
      {
        reason: "session_command_mismatch",
        type: command.type,
        session_match_id: session.match_id,
        command_match_id: command.match_id,
        session_client_id: session.client_id,
        command_client_id: command.client_id
      },
      should_log_events
    );
    sendJson(session.socket, {
      type: "command_rejected",
      reason: "session_command_mismatch"
    });
    return;
  }

  const match = registry.get(command.match_id);
  if (match === undefined) {
    sendJson(session.socket, {
      type: "command_rejected",
      reason: "invalid_match_id"
    });
    return;
  }

  const seat_command = { ...command, client_id: session.seat_client_id };
  const state_before_command = match.persistedState();
  const result = match.handleCommand(seat_command);
  if (!result.accepted) {
    logServerEvent(
      "command rejected",
      {
        reason: result.reason,
        type: command.type,
        match_id: command.match_id,
        client_id: command.client_id,
        player_id: command.player_id ?? null,
        seen_revision: command.seen_revision
      },
      should_log_events
    );
    sendJson(session.socket, {
      type: "command_rejected",
      reason: result.reason,
      server_revision: match.getRevision()
    });
    if (result.reason === "stale_revision") {
      sendJson(session.socket, {
        type: "match_snapshot",
        snapshot: match.snapshotFor(session.seat_client_id)
      });
    }
    return;
  }

  match.refreshTurnDeadline(Date.now(), turn_timeout_ms);

  if (!await persistMatch(
    options.persistence,
    match,
    state_before_command,
    session.socket,
    buildJournalEntry(match, options.build_version, "player_command", command.player_id ?? null, {
      type: command.type,
      payload: command.payload
    }, result.events)
  )) {
    return;
  }

  logServerEvent(
    "command accepted",
    {
      type: command.type,
      match_id: command.match_id,
      client_id: command.client_id,
      player_id: command.player_id ?? null,
      seen_revision: command.seen_revision,
      event_count: result.events.length,
      events: result.events.map(summarizeRevisionedEvent)
    },
    should_log_events
  );
  for (const log_entry of options.describe_accepted_command?.(result, seat_command) ?? []) {
    logServerEvent(log_entry.message, log_entry.fields, should_log_events);
  }
  sendEventsToMatch(sessions, command.match_id, result.events);
  sendSnapshotsToMatch(registry, sessions, command.match_id);
  schedule_turn_timeout(command.match_id);
}

function logServerEvent(message: string, fields: Record<string, unknown>, should_log_events: boolean): void {
  if (!should_log_events) {
    return;
  }

  console.log(message, JSON.stringify(fields));
}

function summarizeRevisionedEvent(event: RevisionedMatchEvent): Record<string, unknown> {
  if (typeof event.event !== "object" || event.event === null || Array.isArray(event.event)) {
    return {
      revision: event.revision,
      event: event.event
    };
  }

  return {
    revision: event.revision,
    ...event.event
  };
}

function closeReplacedClientSessions(
  sessions: ReadonlySet<ClientSession>,
  current_session: ClientSession,
  match_id: string,
  client_id: string
): void {
  for (const session of sessions) {
    if (session === current_session) {
      continue;
    }
    if (session.match_id !== match_id || session.seat_client_id !== client_id) {
      continue;
    }
    session.is_takeover_replaced = true;
    sendJson(session.socket, {
      type: "session_replaced",
      reason: "client_id_joined_elsewhere"
    });
    session.socket.close(4000, "client_id_joined_elsewhere");
  }
}

function sendSnapshotsToMatch<State, Snapshot, Definition>(
  registry: MatchRegistry<State, Snapshot, Definition>,
  sessions: ReadonlySet<ClientSession>,
  match_id: string
): void {
  const match = registry.get(match_id);
  if (match === undefined) {
    return;
  }
  for (const session of sessions) {
    if (session.match_id !== match_id || session.socket.readyState !== session.socket.OPEN) {
      continue;
    }
    sendJson(session.socket, {
      type: "match_snapshot",
      snapshot: match.snapshotFor(session.seat_client_id)
    });
  }
}

function sendEventsToMatch(
  sessions: ReadonlySet<ClientSession>,
  match_id: string,
  events: readonly RevisionedMatchEvent[]
): void {
  for (const event of events) {
    for (const session of sessions) {
      if (session.match_id !== match_id || session.socket.readyState !== session.socket.OPEN) {
        continue;
      }
      sendJson(session.socket, {
        type: "match_event",
        match_id: event.match_id,
        revision: event.revision,
        event: event.event
      });
    }
  }
}

function operationKey(data: RawData, session: ClientSession): string {
  const parsed_message = parseIncomingMessage(data);
  if (parsed_message !== null && typeof parsed_message.match_id === "string" && parsed_message.match_id !== "") {
    return `match:${parsed_message.match_id}`;
  }
  if (session.match_id !== null) {
    return `match:${session.match_id}`;
  }
  return `connection:${session.connection_id}`;
}

async function loadMatch<State, Snapshot, Definition>(
  registry: MatchRegistry<State, Snapshot, Definition>,
  persistence: MatchPersistence<State> | undefined,
  match_id: string
): Promise<MatchSession<State, Snapshot, Definition> | undefined> {
  const in_memory_match = registry.get(match_id);
  if (in_memory_match !== undefined || persistence === undefined) {
    return in_memory_match;
  }
  let persisted_match: PersistedMatch<State> | undefined;
  try {
    persisted_match = await persistence.load(match_id);
  } catch (error: unknown) {
    throw new MatchPersistenceUnavailableError(error);
  }
  return persisted_match === undefined ? undefined : registry.restore(persisted_match);
}

async function persistMatch<State, Snapshot, Definition>(
  persistence: MatchPersistence<State> | undefined,
  match: MatchSession<State, Snapshot, Definition>,
  previous_state: PersistedMatch<State>,
  socket: WebSocket,
  journal_entry?: MatchJournalEntry
): Promise<boolean> {
  if (persistence === undefined) {
    return true;
  }
  try {
    await persistence.save(match.persistedState(), journal_entry);
    return true;
  } catch (error: unknown) {
    match.restoreFrom(previous_state);
    console.error("match persistence failed", error);
    sendJson(socket, {
      type: "command_rejected",
      reason: "persistence_unavailable"
    });
    return false;
  }
}

async function saveMatchOrRestore<State, Snapshot, Definition>(
  persistence: MatchPersistence<State> | undefined,
  match: MatchSession<State, Snapshot, Definition>,
  previous_state: PersistedMatch<State>,
  journal_entry?: MatchJournalEntry
): Promise<void> {
  if (persistence === undefined) {
    return;
  }
  try {
    await persistence.save(match.persistedState(), journal_entry);
  } catch (error: unknown) {
    match.restoreFrom(previous_state);
    throw new MatchPersistenceUnavailableError(error);
  }
}

function buildJournalEntry<State, Snapshot, Definition>(
  match: MatchSession<State, Snapshot, Definition>,
  server_build_version: string,
  source: MatchJournalEntry["source"],
  actor_player_id: string | null,
  action: Readonly<Record<string, JsonValue>>,
  events: readonly RevisionedMatchEvent[]
): MatchJournalEntry {
  const persisted = match.persistedState();
  const state_sha256 = createHash("sha256").update(JSON.stringify({
    revision: persisted.revision,
    phase: persisted.phase,
    state: persisted.state
  }), "utf8").digest("hex");
  return {
    schema_version: 1,
    match_id: persisted.match_id,
    revision: persisted.revision,
    occurred_at: new Date().toISOString(),
    server_build_version,
    source,
    actor_player_id,
    action,
    events: events.map((event) => event.event),
    state_sha256
  };
}

function parseIncomingMessage(data: RawData): IncomingMessage | null {
  try {
    const parsed_message: unknown = JSON.parse(data.toString());
    if (typeof parsed_message !== "object" || parsed_message === null || Array.isArray(parsed_message)) {
      return null;
    }
    return parsed_message as IncomingMessage;
  } catch {
    return null;
  }
}

function parseJoinIdentity(message: IncomingMessage): JoinIdentity | string {
  if (typeof message.match_id !== "string" || message.match_id.trim() === "") {
    return "invalid_match_id";
  }
  if (typeof message.client_id !== "string" || message.client_id.trim() === "") {
    return "invalid_client_id";
  }
  return {
    match_id: message.match_id,
    client_id: message.client_id
  };
}

function parseSnapshotRequestIdentity(message: IncomingMessage): SnapshotRequestIdentity | string {
  if (typeof message.match_id !== "string" || message.match_id.trim() === "") {
    return "invalid_match_id";
  }
  if (typeof message.client_id !== "string" || message.client_id.trim() === "") {
    return "invalid_client_id";
  }
  if (typeof message.seen_revision !== "number" || !Number.isInteger(message.seen_revision)) {
    return "invalid_seen_revision";
  }
  return {
    match_id: message.match_id,
    client_id: message.client_id,
    seen_revision: message.seen_revision
  };
}

function parseCommandMessage(message: IncomingMessage): CommandEnvelope | string {
  if (typeof message.type !== "string" || message.type.trim() === "") {
    return "invalid_command_type";
  }
  if (typeof message.match_id !== "string" || message.match_id.trim() === "") {
    return "invalid_match_id";
  }
  if (typeof message.client_id !== "string" || message.client_id.trim() === "") {
    return "invalid_client_id";
  }
  if (typeof message.player_id !== "string" || message.player_id.trim() === "") {
    return "invalid_player_id";
  }
  if (typeof message.seen_revision !== "number" || !Number.isInteger(message.seen_revision)) {
    return "invalid_seen_revision";
  }
  if (!isJsonObject(message.payload)) {
    return "invalid_payload";
  }
  return {
    type: message.type,
    match_id: message.match_id,
    client_id: message.client_id,
    player_id: message.player_id,
    seen_revision: message.seen_revision,
    payload: message.payload
  };
}

function sendJson(socket: WebSocket, message: unknown): void {
  socket.send(JSON.stringify(message));
}

function isJsonObject(value: unknown): value is Record<string, JsonValue> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every(isJsonValue);
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null) {
    return true;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }
  return isJsonObject(value);
}
