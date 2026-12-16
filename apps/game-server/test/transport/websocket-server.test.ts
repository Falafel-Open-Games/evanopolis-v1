import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { AddressInfo } from "node:net";
import test from "node:test";
import WebSocket from "ws";
import { EvanopolisRulesAdapter } from "../../src/evanopolis-rules/evanopolis-rules-adapter.js";
import type { EvanopolisMatchState } from "../../src/evanopolis-rules/evanopolis-state.js";
import { parseEvanopolisJoinConfiguration } from "../../src/evanopolis-rules/room-options.js";
import {
  PersistedMatchFormatVersion,
  type MatchJournalEntry,
  type MatchPersistence,
  type PersistedMatch,
  type SettlementIndexItem,
  type SettlementIndexPage
} from "../../src/multiplayer-core/match-persistence.js";
import { createMatchWebSocketServer } from "../../src/multiplayer-core/websocket-server.js";
import { createHealthServer } from "../../src/server.js";

interface ReceivedMessage {
  readonly type: string;
  readonly [key: string]: unknown;
}

interface TestClient {
  readonly socket: WebSocket;
  readonly messages: ReceivedMessage[];
  is_closed: boolean;
}

class MemoryMatchPersistence<State> implements MatchPersistence<State> {
  readonly matches = new Map<string, PersistedMatch<State>>();
  readonly journals = new Map<string, MatchJournalEntry[]>();
  readonly settlements: SettlementIndexItem[] = [];
  fail_load = false;
  fail_revision: number | undefined;
  fail_next_timeout_save = false;

  async load(match_id: string): Promise<PersistedMatch<State> | undefined> {
    if (this.fail_load) {
      throw new Error("simulated persistence load failure");
    }
    const match = this.matches.get(match_id);
    return match === undefined ? undefined : structuredClone(match);
  }

  async loadActiveMatches(): Promise<readonly PersistedMatch<State>[]> {
    return structuredClone([...this.matches.values()].filter((match) =>
      match.phase === "active" && match.format_version === PersistedMatchFormatVersion
    ));
  }

  async loadJournal(match_id: string): Promise<readonly MatchJournalEntry[]> {
    if (this.fail_load) {
      throw new Error("simulated persistence load failure");
    }
    return structuredClone(this.journals.get(match_id) ?? []);
  }

  async listSettlements(after_cursor: string, limit: number): Promise<SettlementIndexPage> {
    if (this.fail_load) {
      throw new Error("simulated persistence load failure");
    }
    const rows = this.settlements.filter((item) => BigInt(item.cursor) > BigInt(after_cursor));
    const items = rows.slice(0, limit);
    return {
      items: structuredClone(items),
      next_cursor: items.at(-1)?.cursor ?? after_cursor,
      has_more: rows.length > limit
    };
  }

  async save(match: PersistedMatch<State>, journal_entry?: MatchJournalEntry): Promise<void> {
    if (this.fail_next_timeout_save && journal_entry?.source === "turn_timeout") {
      this.fail_next_timeout_save = false;
      throw new Error("simulated transient timeout persistence failure");
    }
    if (match.revision === this.fail_revision) {
      throw new Error("simulated persistence failure");
    }
    if (journal_entry !== undefined) {
      const entries = this.journals.get(match.match_id) ?? [];
      const existing = entries.find((entry) => entry.revision === journal_entry.revision);
      if (existing !== undefined && JSON.stringify(existing) !== JSON.stringify(journal_entry)) {
        throw new Error("match_journal_revision_conflict");
      }
      if (existing === undefined) {
        this.journals.set(match.match_id, [...entries, structuredClone(journal_entry)]);
      }
      if (
        journal_entry.events.some((event) => event.type === "game_ended")
        && !this.settlements.some((item) => item.match_id === match.match_id)
      ) {
        this.settlements.push({
          cursor: String(this.settlements.length + 1),
          match_id: match.match_id,
          finalized_revision: journal_entry.revision,
          finalized_at: journal_entry.occurred_at
        });
      }
    }
    this.matches.set(match.match_id, structuredClone(match));
  }
}

test("connected active player is advanced when the turn deadline expires", async () => {
  const persistence = new MemoryMatchPersistence<EvanopolisMatchState>();
  const server = createMatchWebSocketServer({
    service_name: "evanopolis-game-server",
    build_version: "test",
    default_player_count: 2,
    rules: new EvanopolisRulesAdapter(),
    parse_join_configuration: () => ({ player_count: 2 }),
    persistence,
    turn_timeout_ms: 100,
    should_log_events: false
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const url = `ws://127.0.0.1:${address.port}/match`;
  const player_one = await openClient(url);
  const player_two = await openClient(url);

  try {
    await waitForMessage(player_one.messages, "connection_ready", () => true);
    player_one.socket.send(JSON.stringify({
      type: "join_match", match_id: "turn-timer-demo", client_id: "client-a"
    }));
    await waitForMessage(player_one.messages, "join_accepted", () => true);

    await waitForMessage(player_two.messages, "connection_ready", () => true);
    player_two.socket.send(JSON.stringify({
      type: "join_match", match_id: "turn-timer-demo", client_id: "client-b"
    }));
    await waitForMessage(player_two.messages, "match_snapshot", (message) => snapshotPhase(message) === "active");

    const timed_snapshot = await waitForMessage(
      player_two.messages,
      "match_snapshot",
      (message) => typeof snapshotField(message, "turn_deadline_at") === "string"
    );
    assert.equal(snapshotPlayerConnected(timed_snapshot, "player_1"), true);
    const original_deadline = snapshotField(timed_snapshot, "turn_deadline_at");
    player_one.socket.send(JSON.stringify({
      type: "request_roll",
      match_id: "turn-timer-demo",
      client_id: "client-a",
      player_id: "player_1",
      seen_revision: 2,
      payload: {}
    }));
    const rolled_snapshot = await waitForMessage(
      player_two.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 3
    );
    assert.equal(snapshotField(rolled_snapshot, "turn_deadline_at"), original_deadline);
    const skipped = await waitForMessage(
      player_two.messages,
      "match_event",
      (message) => matchEventType(message) === "turn_timed_out"
    );
    assert.equal(matchEventField(skipped, "player_id"), "player_1");
    const advanced = await waitForMessage(
      player_two.messages,
      "match_snapshot",
      (message) => snapshotActivePlayer(message) === "player_2"
    );
    assert.deepEqual(snapshotAvailableActions(advanced), ["request_roll"]);
    assert.equal(persistence.matches.get("turn-timer-demo")?.revision, 4);
    assert.equal(typeof persistence.matches.get("turn-timer-demo")?.turn_deadline_at, "string");
    assert.deepEqual(
      persistence.journals.get("turn-timer-demo")?.map((entry) => entry.source),
      ["seat_joined", "seat_joined", "player_command", "turn_timeout"]
    );
    assert.equal(persistence.journals.get("turn-timer-demo")?.[3]?.actor_player_id, "player_1");
  } finally {
    if (!player_one.is_closed) {
      player_one.socket.close();
    }
    if (!player_two.is_closed) {
      player_two.socket.close();
    }
    server.close();
    await once(server, "close");
  }
});

test("turn timeout retries a transient persistence failure without client activity", async () => {
  const persistence = new MemoryMatchPersistence<EvanopolisMatchState>();
  persistence.fail_next_timeout_save = true;
  const server = createPersistentTestServer(persistence, 250);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const url = `ws://127.0.0.1:${address.port}/match`;
  const player_one = await openClient(url);
  const player_two = await openClient(url);

  try {
    const match_id = "turn-timeout-retry";
    player_one.socket.send(JSON.stringify({ type: "join_match", match_id, client_id: "client-a" }));
    await waitForMessage(player_one.messages, "join_accepted", () => true);
    player_two.socket.send(JSON.stringify({ type: "join_match", match_id, client_id: "client-b" }));
    const active = await waitForMessage(
      player_two.messages, "match_snapshot", (message) => snapshotPhase(message) === "active"
    );
    assert.equal(snapshotActivePlayer(active), "player_1");

    const advanced = await waitForMessage(
      player_two.messages, "match_snapshot", (message) => snapshotActivePlayer(message) === "player_2", 5_000
    );
    assert.equal(persistence.fail_next_timeout_save, false);
    assert.equal(snapshotRevision(advanced), snapshotRevision(active) + 1);
    const timeout_entries = persistence.journals.get(match_id)?.filter((entry) => entry.source === "turn_timeout");
    assert.equal(timeout_entries?.length, 1);
    assert.equal(timeout_entries?.[0]?.actor_player_id, "player_1");
  } finally {
    player_one.socket.close();
    player_two.socket.close();
    server.close();
    await once(server, "close");
  }
});

test("paid seats follow verified wallets across browser ids and reject extra seats", async () => {
  const server = createMatchWebSocketServer({
    service_name: "evanopolis-game-server",
    build_version: "test",
    default_player_count: 2,
    rules: new EvanopolisRulesAdapter(),
    parse_join_configuration: async (message) => {
      if (message.mode !== "paid_room") {
        return { player_count: 2, join_mode: "free_play" };
      }
      return {
        player_count: 2,
        join_mode: "paid_room",
        seat_client_id: `wallet:${String(message.auth_token)}`,
        seat_index: message.auth_token === "wallet-a" ? 1 : 0
      };
    },
    should_log_events: false
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const url = `ws://127.0.0.1:${address.port}/match`;
  const clients: TestClient[] = [];

  async function join(mode: string, client_id: string, auth_token: string): Promise<ReceivedMessage> {
    const client = await openClient(url);
    clients.push(client);
    await waitForMessage(client.messages, "connection_ready", () => true);
    client.socket.send(JSON.stringify({ type: "join_match", mode, match_id: "paid-demo", client_id, auth_token }));
    return waitForMessage(client.messages, mode === "free_play" ? "command_rejected" : "join_accepted", () => true);
  }

  try {
    const first = await join("paid_room", "browser-a", "wallet-a");
    assert.equal(first.player_id, "player_2");
    const replacement = await join("paid_room", "browser-b", "wallet-a");
    assert.equal(replacement.player_id, "player_2");
    await waitForMessage(clients[0]!.messages, "session_replaced", () => true);
    const second = await join("paid_room", "browser-a", "wallet-b");
    assert.equal(second.player_id, "player_1");
    await waitForMessage(clients[2]!.messages, "match_snapshot", (message) => snapshotPhase(message) === "active");
    clients[2]!.socket.send(JSON.stringify({
      type: "request_roll", match_id: "paid-demo", client_id: "browser-a",
      player_id: "player_1", seen_revision: 2, payload: {}
    }));
    await waitForMessage(clients[2]!.messages, "match_event", (message) => matchEventType(message) === "dice_rolled");
    const full_client = await openClient(url);
    clients.push(full_client);
    await waitForMessage(full_client.messages, "connection_ready", () => true);
    full_client.socket.send(JSON.stringify({
      type: "join_match", mode: "paid_room", match_id: "paid-demo", client_id: "browser-c", auth_token: "wallet-c"
    }));
    const full = await waitForMessage(full_client.messages, "command_rejected", () => true);
    assert.equal(full.reason, "room_full");
    const free_play = await join("free_play", "browser-d", "");
    assert.equal(free_play.reason, "join_mode_mismatch");
  } finally {
    for (const client of clients) {
      if (!client.is_closed) {
        client.socket.close();
      }
    }
    server.close();
    await once(server, "close");
  }
});

test("health endpoint returns service status", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/health`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.service, "evanopolis-game-server");
    assert.equal(typeof body.version, "string");
    assert.notEqual(body.version, "");
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("unknown HTTP endpoint returns not_found", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/unknown`);
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.deepEqual(body, {
      ok: false,
      reason: "not_found"
    });
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("settlement lookup requires authentication and returns immutable final evidence", async () => {
  const persistence = new MemoryMatchPersistence<EvanopolisMatchState>();
  persistence.matches.set("active-evidence", settlementApiMatch("active-evidence", "active"));
  persistence.matches.set("final-evidence", settlementApiMatch("final-evidence", "finished"));
  persistence.settlements.push(
    {
      cursor: "1",
      match_id: "final-evidence",
      finalized_revision: 7,
      finalized_at: "2026-12-01T13:00:00.000Z"
    },
    {
      cursor: "2",
      match_id: "later-evidence",
      finalized_revision: 12,
      finalized_at: "2026-12-01T14:00:00.000Z"
    }
  );
  const server = createMatchWebSocketServer({
    service_name: "evanopolis-game-server",
    build_version: "test",
    default_player_count: 2,
    rules: new EvanopolisRulesAdapter(),
    parse_join_configuration: () => ({ player_count: 2 }),
    persistence,
    settlement_api_token: "test-settlement-token",
    build_settlement_evidence: (persisted) => persisted.phase === "finished"
      ? { schema_version: 1, match_id: persisted.match_id, revision: persisted.revision }
      : undefined,
    should_log_events: false
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const base_url = `http://127.0.0.1:${address.port}/v1/settlements`;
    const unauthorized = await fetch(`${base_url}/final-evidence`);
    assert.equal(unauthorized.status, 401);
    assert.equal(unauthorized.headers.get("www-authenticate"), "Bearer");

    const headers = { authorization: "Bearer test-settlement-token" };
    const unauthorized_list = await fetch(`http://127.0.0.1:${address.port}/v1/settlements`);
    assert.equal(unauthorized_list.status, 401);
    const invalid_page = await fetch(
      `http://127.0.0.1:${address.port}/v1/settlements?after=nope`,
      { headers }
    );
    assert.equal(invalid_page.status, 400);
    assert.equal((await invalid_page.json()).reason, "invalid_pagination");
    const oversized_cursor = await fetch(
      `http://127.0.0.1:${address.port}/v1/settlements?after=9223372036854775808`,
      { headers }
    );
    assert.equal(oversized_cursor.status, 400);
    const first_page_response = await fetch(
      `http://127.0.0.1:${address.port}/v1/settlements?after=0&limit=1`,
      { headers }
    );
    assert.equal(first_page_response.status, 200);
    const first_page = await first_page_response.json();
    assert.equal(first_page.items.length, 1);
    assert.equal(first_page.items[0]?.match_id, "final-evidence");
    assert.equal(first_page.next_cursor, "1");
    assert.equal(first_page.has_more, true);
    const second_page = await (
      await fetch(`http://127.0.0.1:${address.port}/v1/settlements?after=1&limit=1`, { headers })
    ).json();
    assert.equal(second_page.items[0]?.match_id, "later-evidence");
    assert.equal(second_page.next_cursor, "2");
    assert.equal(second_page.has_more, false);

    const missing = await fetch(`${base_url}/missing-evidence`, { headers });
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).reason, "match_not_found");

    const active = await fetch(`${base_url}/active-evidence`, { headers });
    assert.equal(active.status, 409);
    assert.equal((await active.json()).reason, "settlement_not_final");

    const first = await fetch(`${base_url}/final-evidence`, { headers });
    const second = await fetch(`${base_url}/final-evidence`, { headers });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("cache-control"), "no-store");
    assert.deepEqual(await first.json(), await second.json());

    const incomplete_journal = await fetch(
      `http://127.0.0.1:${address.port}/v1/matches/final-evidence/journal`,
      { headers }
    );
    assert.equal(incomplete_journal.status, 409);
    assert.equal((await incomplete_journal.json()).reason, "journal_incomplete");
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("journal lookup returns compact authoritative transitions without client identifiers", async () => {
  const persistence = new MemoryMatchPersistence<EvanopolisMatchState>();
  const server = createMatchWebSocketServer({
    service_name: "evanopolis-game-server",
    build_version: "test",
    default_player_count: 2,
    rules: new EvanopolisRulesAdapter(),
    parse_join_configuration: () => ({ player_count: 2 }),
    persistence,
    settlement_api_token: "test-settlement-token",
    should_log_events: false
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const socket_url = `ws://127.0.0.1:${address.port}/match`;
  const player_one = await openClient(socket_url);
  const player_two = await openClient(socket_url);

  try {
    await waitForMessage(player_one.messages, "connection_ready", () => true);
    player_one.socket.send(JSON.stringify({
      type: "join_match", match_id: "journal-demo", client_id: "client-a"
    }));
    await waitForMessage(player_one.messages, "join_accepted", () => true);
    await waitForMessage(player_two.messages, "connection_ready", () => true);
    player_two.socket.send(JSON.stringify({
      type: "join_match", match_id: "journal-demo", client_id: "client-b"
    }));
    await waitForMessage(
      player_one.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 2
    );
    player_one.socket.send(JSON.stringify({
      type: "request_roll",
      match_id: "journal-demo",
      client_id: "client-a",
      player_id: "player_1",
      seen_revision: 2,
      payload: {}
    }));
    await waitForMessage(
      player_one.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 3
    );

    const base_url = `http://127.0.0.1:${address.port}/v1/matches/journal-demo/journal`;
    assert.equal((await fetch(base_url)).status, 401);
    const response = await fetch(base_url, {
      headers: { authorization: "Bearer test-settlement-token" }
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json() as {
      current_revision: number;
      entries: MatchJournalEntry[];
    };
    assert.equal(body.current_revision, 3);
    assert.deepEqual(body.entries.map((entry) => entry.revision), [1, 2, 3]);
    assert.deepEqual(body.entries.map((entry) => entry.source), [
      "seat_joined",
      "seat_joined",
      "player_command"
    ]);
    assert.equal(body.entries[2]?.action.type, "request_roll");
    assert.equal(body.entries[2]?.server_build_version, "test");
    assert.ok((body.entries[2]?.events.length ?? 0) > 0);
    assert.match(body.entries[2]?.state_sha256 ?? "", /^[0-9a-f]{64}$/);
    assert.doesNotMatch(JSON.stringify(body), /client-a|client-b/);
  } finally {
    if (!player_one.is_closed) {
      player_one.socket.close();
    }
    if (!player_two.is_closed) {
      player_two.socket.close();
    }
    server.close();
    await once(server, "close");
  }
});

test("join_match supports async join configuration", async () => {
  const server = createMatchWebSocketServer({
    service_name: "evanopolis-game-server",
    build_version: "test",
    default_player_count: 3,
    rules: new EvanopolisRulesAdapter(),
    parse_join_configuration: async () => ({
      player_count: 2
    }),
    should_log_events: false
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let client: TestClient | undefined;

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(JSON.stringify({ type: "join_match", match_id: "async-demo", client_id: "client-a" }));

    const join = await waitForMessage(client.messages, "join_accepted", () => true);
    assert.equal(join.role, "player");
    const snapshot = await waitForMessage(
      client.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "waiting_for_players"
    );
    assert.equal(snapshotPlayers(snapshot).length, 2);
  } finally {
    if (client !== undefined && !client.is_closed) {
      client.socket.close();
      await waitForClose(client);
    }
    server.close();
    await once(server, "close");
  }
});

test("async join configuration failure rejects the join", async () => {
  const server = createMatchWebSocketServer({
    service_name: "evanopolis-game-server",
    build_version: "test",
    default_player_count: 3,
    rules: new EvanopolisRulesAdapter(),
    parse_join_configuration: async () => {
      throw new Error("mock admission unavailable");
    },
    should_log_events: false
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let client: TestClient | undefined;

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(JSON.stringify({ type: "join_match", match_id: "async-demo", client_id: "client-a" }));

    const rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "internal_server_error"
    );
    assert.equal(rejection.reason, "internal_server_error");
  } finally {
    if (client !== undefined && !client.is_closed) {
      client.socket.close();
      await waitForClose(client);
    }
    server.close();
    await once(server, "close");
  }
});

test("websocket clients can join, receive broadcasts, and send turn commands", async () => {
  const server = createMatchWebSocketServer({
    service_name: "evanopolis-game-server",
    build_version: "test",
    default_player_count: 3,
    rules: new EvanopolisRulesAdapter(),
    parse_join_configuration: () => ({
      player_count: 3,
      initial_state_options: { random_seed: "transport-demo-0" }
    }),
    should_log_events: false
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const clients: TestClient[] = [];

  try {
    const match_id = "demo-0";
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client_a = await openClient(url);
    const client_b = await openClient(url);
    const client_c = await openClient(url);
    clients.push(client_a, client_b, client_c);

    const ready_a = await waitForMessage(client_a.messages, "connection_ready", () => true);
    assert.match(String(ready_a.connection_id), /^conn_[0-9]+$/);

    client_a.socket.send(JSON.stringify({ type: "join_match", match_id, client_id: "client-a" }));
    client_b.socket.send(JSON.stringify({ type: "join_match", match_id, client_id: "client-b" }));
    client_c.socket.send(JSON.stringify({ type: "join_match", match_id, client_id: "client-c" }));

    const definition_a = await waitForMessage(client_a.messages, "match_definition", () => true);
    assert.equal(definitionRuleset(definition_a), "evanopolis_v1");
    assert.equal(definitionSpaces(definition_a).length, 36);
    assert.equal(definitionSpaces(definition_a)[1]?.space_id, "terrain_caracas_1");

    const active_snapshot_a = await waitForMessage(
      client_a.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "active"
    );
    await waitForMessage(client_b.messages, "match_snapshot", (message) => snapshotPhase(message) === "active");
    const active_snapshot = await waitForMessage(
      client_c.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "active"
    );

    assert.equal(snapshotHasField(active_snapshot_a, "spaces"), false);
    assert.equal(snapshotRevision(active_snapshot), 3);

    client_a.socket.send(
      JSON.stringify({
        type: "request_roll",
        match_id,
        client_id: "client-a",
        player_id: "player_1",
        seen_revision: 3,
        payload: {}
      })
    );

    const roll_event_a = await waitForMessage(
      client_a.messages,
      "match_event",
      (message) => message.revision === 4 && matchEventType(message) === "dice_rolled"
    );
    const roll_event_b = await waitForMessage(
      client_b.messages,
      "match_event",
      (message) => message.revision === 4 && matchEventType(message) === "dice_rolled"
    );
    const roll_snapshot_a = await waitForMessage(
      client_a.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 4
    );
    const roll_snapshot_b = await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 4
    );

    assertEventArrivedBeforeSnapshot(client_a.messages, roll_event_a, roll_snapshot_a);
    assertEventArrivedBeforeSnapshot(client_b.messages, roll_event_b, roll_snapshot_b);
    assert.equal(roll_event_a.match_id, match_id);
    assert.equal(roll_event_b.match_id, match_id);
    assert.equal(matchEventField(roll_event_a, "player_id"), "player_1");
    assert.equal(matchEventField(roll_event_b, "player_id"), "player_1");
    assert.equal(snapshotDiceTotal(roll_snapshot_a), snapshotDiceTotal(roll_snapshot_b));
    assert.ok(snapshotAvailableActions(roll_snapshot_a).includes("request_end_turn"));
    assert.ok(snapshotAvailableActions(roll_snapshot_a).every((action) =>
      action === "request_purchase_property" || action === "request_end_turn"
    ));
    assert.deepEqual(snapshotAvailableActions(roll_snapshot_b), []);

    client_a.socket.send(
      JSON.stringify({
        type: "request_end_turn",
        match_id,
        client_id: "client-a",
        player_id: "player_1",
        seen_revision: 4,
        payload: {}
      })
    );

    const end_turn_event_a = await waitForMessage(
      client_a.messages,
      "match_event",
      (message) => message.revision === 5 && matchEventType(message) === "turn_ended"
    );
    const end_turn_event_b = await waitForMessage(
      client_b.messages,
      "match_event",
      (message) => message.revision === 5 && matchEventType(message) === "turn_ended"
    );
    const end_turn_snapshot_a = await waitForMessage(
      client_a.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 5
    );
    const end_turn_snapshot_b = await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 5
    );

    assertEventArrivedBeforeSnapshot(client_a.messages, end_turn_event_a, end_turn_snapshot_a);
    assertEventArrivedBeforeSnapshot(client_b.messages, end_turn_event_b, end_turn_snapshot_b);
    assert.equal(matchEventField(end_turn_event_a, "player_id"), "player_1");
    assert.equal(matchEventField(end_turn_event_a, "next_player_id"), "player_2");
    assert.equal(matchEventField(end_turn_event_b, "next_player_id"), "player_2");
    assert.equal(snapshotActivePlayer(end_turn_snapshot_a), "player_2");
    assert.deepEqual(snapshotAvailableActions(end_turn_snapshot_a), []);
    assert.deepEqual(snapshotAvailableActions(end_turn_snapshot_b), ["request_roll"]);

  } finally {
    for (const client of clients) {
      if (!client.is_closed) {
        client.socket.close();
      }
    }
    server.close();
    await once(server, "close");
  }
});

test("stale gameplay command returns the authoritative snapshot to its client", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const clients: TestClient[] = [];
  try {
    const match_id = "stale-resync";
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    for (const client_id of ["client-a", "client-b", "client-c"]) {
      const client = await openClient(url);
      clients.push(client);
      await waitForMessage(client.messages, "connection_ready", () => true);
      client.socket.send(JSON.stringify({ type: "join_match", match_id, client_id }));
    }

    const client_b = clients[1]!;
    await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "active" && snapshotRevision(message) === 3
    );
    client_b.messages.length = 0;
    client_b.socket.send(JSON.stringify({
      type: "request_roll",
      match_id,
      client_id: "client-b",
      player_id: "player_2",
      seen_revision: 2,
      payload: {}
    }));

    const rejection = await waitForMessage(
      client_b.messages,
      "command_rejected",
      (message) => message.reason === "stale_revision"
    );
    const snapshot = await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 3
    );
    assert.equal(rejection.server_revision, 3);
    assert.equal(snapshotLocalPlayer(snapshot), "player_2");
    assertMessageArrivedBefore(client_b.messages, rejection, snapshot);
  } finally {
    for (const client of clients) {
      if (!client.is_closed) {
        client.socket.close();
      }
    }
    server.close();
    await once(server, "close");
  }
});

test("snapshot request privately refreshes a joined client without changing revision", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const clients: TestClient[] = [];
  try {
    const match_id = "explicit-snapshot-refresh";
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    for (const client_id of ["client-a", "client-b", "client-c"]) {
      const client = await openClient(url);
      clients.push(client);
      await waitForMessage(client.messages, "connection_ready", () => true);
      client.socket.send(JSON.stringify({ type: "join_match", match_id, client_id }));
    }

    for (const client of clients) {
      await waitForMessage(
        client.messages,
        "match_snapshot",
        (message) => snapshotPhase(message) === "active" && snapshotRevision(message) === 3
      );
      client.messages.length = 0;
    }

    const client_b = clients[1]!;
    client_b.socket.send(JSON.stringify({
      type: "request_snapshot",
      match_id,
      client_id: "client-b",
      seen_revision: 3
    }));
    const explicit_snapshot = await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 3
    );
    assert.equal(snapshotLocalPlayer(explicit_snapshot), "player_2");
    client_b.messages.length = 0;

    client_b.socket.send(JSON.stringify({
      type: "request_snapshot",
      match_id,
      client_id: "client-b",
      seen_revision: 3,
      supports_snapshot_current: true
    }));
    const current = await waitForMessage(
      client_b.messages,
      "snapshot_current",
      (message) => message.revision === 3
    );
    assert.equal(current.revision, 3);
    assert.equal(countMessages(client_b.messages, "match_snapshot"), 0);

    client_b.socket.send(JSON.stringify({
      type: "request_snapshot",
      match_id,
      client_id: "client-b",
      seen_revision: 3,
      supports_snapshot_current: true,
      request_id: "visibility-1"
    }));
    const visibility_snapshot = await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => message.request_id === "visibility-1"
    );
    assert.equal(snapshotRevision(visibility_snapshot), 3);
    assert.equal(snapshotLocalPlayer(visibility_snapshot), "player_2");
    client_b.messages.length = 0;

    client_b.socket.send(JSON.stringify({
      type: "request_snapshot",
      match_id,
      client_id: "client-b",
      seen_revision: 2
    }));
    const refreshed_snapshot = await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 3
    );
    assert.equal(snapshotLocalPlayer(refreshed_snapshot), "player_2");
    assert.equal(refreshed_snapshot.request_id, undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(countMessages(clients[0]!.messages, "match_snapshot"), 0);
    assert.equal(countMessages(clients[2]!.messages, "match_snapshot"), 0);
  } finally {
    for (const client of clients) {
      if (!client.is_closed) {
        client.socket.close();
      }
    }
    server.close();
    await once(server, "close");
  }
});

test("match inspection reports public seat occupancy without joining the room", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const clients: TestClient[] = [];
  try {
    const match_id = "inspectable-room";
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const player = await openClient(url);
    const inspector = await openClient(url);
    clients.push(player, inspector);
    await waitForMessage(player.messages, "connection_ready", () => true);
    await waitForMessage(inspector.messages, "connection_ready", () => true);

    player.socket.send(JSON.stringify({ type: "join_match", match_id, client_id: "client-a", player_count: 6 }));
    await waitForMessage(player.messages, "join_accepted", () => true);
    inspector.socket.send(JSON.stringify({ type: "inspect_match", match_id }));
    const presence = await waitForMessage(inspector.messages, "match_presence", () => true);
    assert.deepEqual(presence, {
      type: "match_presence",
      match_id,
      exists: true,
      player_count: 6,
      joined_player_count: 1,
      connected_player_count: 1,
      phase: "waiting_for_players"
    });

    inspector.socket.send(JSON.stringify({ type: "inspect_match", match_id: "missing-room" }));
    const missing = await waitForMessage(
      inspector.messages,
      "match_presence",
      (message) => message.match_id === "missing-room"
    );
    assert.deepEqual(missing, {
      type: "match_presence",
      match_id: "missing-room",
      exists: false
    });
  } finally {
    for (const client of clients) {
      if (!client.is_closed) {
        client.socket.close();
      }
    }
    server.close();
    await once(server, "close");
  }
});

test("persisted match survives server restart and accepts the next command", async () => {
  const persistence = new MemoryMatchPersistence<EvanopolisMatchState>();
  const match_id = "restart-survival";
  const first_server = createPersistentTestServer(persistence);
  const first_clients: TestClient[] = [];
  first_server.listen(0, "127.0.0.1");
  await once(first_server, "listening");

  try {
    const address = first_server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    for (const client_id of ["client-a", "client-b"]) {
      const client = await openClient(url);
      first_clients.push(client);
      await waitForMessage(client.messages, "connection_ready", () => true);
      client.socket.send(JSON.stringify({ type: "join_match", match_id, client_id, player_count: 2 }));
    }
    await waitForMessage(
      first_clients[0]!.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "active" && snapshotRevision(message) === 2
    );
  } finally {
    for (const client of first_clients) {
      client.socket.close();
      await waitForClose(client);
    }
    first_server.close();
    await once(first_server, "close");
  }

  const second_server = createPersistentTestServer(persistence);
  const second_clients: TestClient[] = [];
  second_server.listen(0, "127.0.0.1");
  await once(second_server, "listening");
  try {
    const address = second_server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    for (const client_id of ["client-a", "client-b"]) {
      const client = await openClient(url);
      second_clients.push(client);
      await waitForMessage(client.messages, "connection_ready", () => true);
      client.socket.send(JSON.stringify({ type: "join_match", match_id, client_id, player_count: 2 }));
    }
    const restored = await waitForMessage(
      second_clients[0]!.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "active"
        && snapshotRevision(message) === 2
        && snapshotPlayerConnected(message, "player_1")
        && snapshotPlayerConnected(message, "player_2")
    );
    assert.equal(snapshotLocalPlayer(restored), "player_1");
    assert.equal(snapshotPlayerConnected(restored, "player_1"), true);
    assert.equal(snapshotPlayerConnected(restored, "player_2"), true);

    second_clients[0]!.socket.send(JSON.stringify({
      type: "request_roll",
      match_id,
      client_id: "client-a",
      player_id: "player_1",
      seen_revision: 2,
      payload: {}
    }));
    await waitForMessage(
      second_clients[0]!.messages,
      "match_event",
      (message) => message.revision === 3 && matchEventType(message) === "dice_rolled"
    );
    await waitForMessage(
      second_clients[1]!.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 3
    );
    assert.equal(persistence.matches.get(match_id)?.revision, 3);
  } finally {
    for (const client of second_clients) {
      if (!client.is_closed) {
        client.socket.close();
      }
    }
    second_server.close();
    await once(second_server, "close");
  }
});

test("server restart restores a full turn and expires it without any client reconnecting", async () => {
  const persistence = new MemoryMatchPersistence<EvanopolisMatchState>();
  const match_id = "restart-expired-deadline";
  const turn_timeout_ms = 400;
  const first_server = createPersistentTestServer(persistence, turn_timeout_ms);
  const first_clients: TestClient[] = [];
  first_server.listen(0, "127.0.0.1");
  await once(first_server, "listening");
  let original_deadline = "";

  try {
    const address = first_server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    for (const client_id of ["client-a", "client-b"]) {
      const client = await openClient(url);
      first_clients.push(client);
      await waitForMessage(client.messages, "connection_ready", () => true);
      client.socket.send(JSON.stringify({ type: "join_match", match_id, client_id, player_count: 2 }));
    }
    const active = await waitForMessage(
      first_clients[0]!.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "active" && snapshotRevision(message) === 2
    );
    original_deadline = String(snapshotField(active, "turn_deadline_at"));
    assert.ok(Date.parse(original_deadline) > Date.now());

    first_clients[0]!.socket.send(JSON.stringify({
      type: "request_roll",
      match_id,
      client_id: "client-a",
      player_id: "player_1",
      seen_revision: 2,
      payload: {}
    }));
    const rolled = await waitForMessage(
      first_clients[1]!.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 3
    );
    assert.equal(snapshotField(rolled, "turn_deadline_at"), original_deadline);
  } finally {
    for (const client of first_clients) {
      client.socket.close();
      await waitForClose(client);
    }
    first_server.close();
    await once(first_server, "close");
  }

  const wait_for_expiry_ms = Math.max(0, Date.parse(original_deadline) - Date.now() + 20);
  await new Promise((resolve) => setTimeout(resolve, wait_for_expiry_ms));

  const before_restart = persistence.matches.get(match_id);
  assert.ok(before_restart !== undefined);
  const waiting_match = {
    ...settlementApiMatch("restart-waiting-room", "active"),
    phase: "waiting_for_players" as const
  };
  const finished_match = settlementApiMatch("restart-finished", "finished");
  await persistence.save(waiting_match);
  await persistence.save(finished_match);

  const second_server = createPersistentTestServer(persistence, turn_timeout_ms);
  const restart_started_at = Date.now();
  await second_server.recoverActiveMatches();
  second_server.listen(0, "127.0.0.1");
  await once(second_server, "listening");
  try {
    const address = second_server.address() as AddressInfo;
    const health = await fetch(`http://127.0.0.1:${address.port}/health`);
    assert.equal(health.status, 200);
    await health.text();

    // The second process has had no WebSocket connections.
    const restored = persistence.matches.get(match_id);
    assert.ok(restored !== undefined && restored.turn_deadline_at !== null);
    assert.ok(Date.parse(restored.turn_deadline_at) >= restart_started_at + turn_timeout_ms);
    assert.notEqual(restored.turn_deadline_at, original_deadline);
    assert.equal(restored.revision, before_restart.revision);
    assert.deepEqual(restored.state, before_restart.state);
    assert.ok(restored.players.every((player) => !player.connected));
    assert.deepEqual(persistence.matches.get(waiting_match.match_id), waiting_match);
    assert.deepEqual(persistence.matches.get(finished_match.match_id), finished_match);

    const test_deadline = Date.parse(restored.turn_deadline_at) + 1_000;
    while (persistence.matches.get(match_id)?.revision === restored.revision && Date.now() < test_deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const advanced = persistence.matches.get(match_id);
    assert.equal(advanced?.revision, restored.revision + 1);
    assert.equal(advanced.state.active_player_index, 1);
    const timeout_entry = persistence.journals.get(match_id)?.at(-1);
    assert.equal(timeout_entry?.actor_player_id, "player_1");
    assert.ok(timeout_entry?.events.some((event) => event.type === "turn_timed_out"));
  } finally {
    second_server.close();
    await once(second_server, "close");
  }
});

test("persistence failure rejects and rolls back a gameplay command", async () => {
  const persistence = new MemoryMatchPersistence<EvanopolisMatchState>();
  const server = createPersistentTestServer(persistence);
  const clients: TestClient[] = [];
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const match_id = "persistence-rollback";
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    for (const client_id of ["client-a", "client-b"]) {
      const client = await openClient(url);
      clients.push(client);
      await waitForMessage(client.messages, "connection_ready", () => true);
      client.socket.send(JSON.stringify({ type: "join_match", match_id, client_id, player_count: 2 }));
    }
    await waitForMessage(clients[0]!.messages, "match_snapshot", (message) => snapshotRevision(message) === 2);
    clients[0]!.messages.length = 0;
    clients[1]!.messages.length = 0;
    persistence.fail_revision = 3;
    clients[0]!.socket.send(JSON.stringify({
      type: "request_roll",
      match_id,
      client_id: "client-a",
      player_id: "player_1",
      seen_revision: 2,
      payload: {}
    }));
    const rejection = await waitForMessage(
      clients[0]!.messages,
      "command_rejected",
      (message) => message.reason === "persistence_unavailable"
    );
    assert.equal(rejection.reason, "persistence_unavailable");
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(countMessages(clients[0]!.messages, "match_event"), 0);
    assert.equal(countMessages(clients[1]!.messages, "match_event"), 0);

    persistence.fail_revision = undefined;
    clients[0]!.socket.send(JSON.stringify({
      type: "request_snapshot",
      match_id,
      client_id: "client-a",
      seen_revision: 1
    }));
    const rolled_back_snapshot = await waitForMessage(
      clients[0]!.messages,
      "match_snapshot",
      (message) => snapshotRevision(message) === 2
    );
    assert.equal(snapshotField(rolled_back_snapshot, "dice"), null);
    assert.equal(persistence.matches.get(match_id)?.revision, 2);
  } finally {
    for (const client of clients) {
      if (!client.is_closed) {
        client.socket.close();
      }
    }
    server.close();
    await once(server, "close");
  }
});

test("persistence load failure reports database unavailability", async () => {
  const persistence = new MemoryMatchPersistence<EvanopolisMatchState>();
  persistence.fail_load = true;
  const server = createPersistentTestServer(persistence);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const client = await openClient(`ws://127.0.0.1:${address.port}/match`);
    await waitForMessage(client.messages, "connection_ready", () => true);
    client.socket.send(JSON.stringify({
      type: "join_match",
      match_id: "unavailable-match-store",
      client_id: "client-a",
      player_count: 2
    }));
    await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "persistence_unavailable"
    );
    client.socket.close();
    await waitForClose(client);
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("join_match can create a two-player match", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client_a = await openClient(url);
    const client_b = await openClient(url);
    const spectator = await openClient(url);
    await waitForMessage(client_a.messages, "connection_ready", () => true);
    await waitForMessage(client_b.messages, "connection_ready", () => true);
    await waitForMessage(spectator.messages, "connection_ready", () => true);

    client_a.socket.send(
      JSON.stringify({ type: "join_match", match_id: "duel", client_id: "client-a", player_count: 2 })
    );
    const waiting_snapshot = await waitForMessage(
      client_a.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "waiting_for_players"
    );
    assert.equal(snapshotPlayers(waiting_snapshot).length, 2);

    client_b.socket.send(
      JSON.stringify({ type: "join_match", match_id: "duel", client_id: "client-b", player_count: 2 })
    );
    const active_snapshot = await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "active"
    );
    assert.equal(snapshotPlayers(active_snapshot).length, 2);
    assert.equal(snapshotRevision(active_snapshot), 2);

    spectator.socket.send(
      JSON.stringify({ type: "join_match", match_id: "duel", client_id: "client-c", player_count: 2 })
    );
    const spectator_join = await waitForMessage(
      spectator.messages,
      "join_accepted",
      (message) => message.role === "spectator"
    );
    assert.equal(spectator_join.spectator_id, "spectator_1");

    client_a.socket.close();
    client_b.socket.close();
    spectator.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("join_match accepts integer-valued JSON number player_count", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send('{"type":"join_match","match_id":"json-number","client_id":"client-a","player_count":2.0}');
    const snapshot = await waitForMessage(
      client.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "waiting_for_players"
    );
    assert.equal(snapshotPlayers(snapshot).length, 2);

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("free-play join rejects obsolete economy overrides", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "join_match",
        match_id: "fixed-free-economy",
        client_id: "client-a",
        player_count: 2,
        ticket_eva: 3
      })
    );
    const rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "free_play_economy_is_fixed"
    );
    assert.equal(rejection.reason, "free_play_economy_is_fixed");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("free-play join uses the finite average economy", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "join_match",
        mode: "free_play",
        match_id: "free-average",
        client_id: "client-a",
        player_count: 2
      })
    );
    const definition = await waitForMessage(client.messages, "match_definition", () => true);
    const snapshot = await waitForMessage(
      client.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "waiting_for_players"
    );
    assert.equal(definitionField(definition, "entry_fee_tier"), "average");
    assert.equal(definitionField(definition, "ticket_micro"), 500_000);
    assert.equal(definitionField(definition, "player_starting_balance_micro"), 400_000);
    assert.equal(snapshotPlayers(snapshot)[0]?.eva_balance, 0.4);
    assert.equal(snapshotPlayers(snapshot)[0]?.eva_balance_micro, 400_000);

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("join_match rejects client random seed unless debug seed override is enabled", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "join_match",
        match_id: "seed-disabled",
        client_id: "client-a",
        random_seed: "debug-seed"
      })
    );
    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "client_random_seed_disabled");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("join_match can create a debug match with a client random seed when enabled", async () => {
  const previous_value = process.env.EVANOPOLIS_ALLOW_CLIENT_RANDOM_SEED;
  process.env.EVANOPOLIS_ALLOW_CLIENT_RANDOM_SEED = "1";
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "join_match",
        match_id: "seed-enabled",
        client_id: "client-a",
        player_count: 2,
        random_seed: "debug-seed"
      })
    );
    const definition = await waitForMessage(client.messages, "match_definition", () => true);
    const snapshot = await waitForMessage(
      client.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "waiting_for_players"
    );
    const expected_commitment = createHash("sha256").update("debug-seed", "utf8").digest("hex");
    assert.equal(definitionField(definition, "random_seed"), undefined);
    assert.equal(snapshotField(snapshot, "random_seed"), undefined);
    assert.equal(definitionField(definition, "random_seed_commitment"), expected_commitment);
    assert.equal(snapshotField(snapshot, "random_seed_commitment"), expected_commitment);
    assert.equal(snapshotField(snapshot, "random_seed_reveal"), undefined);

    client.socket.close();
  } finally {
    if (previous_value === undefined) {
      delete process.env.EVANOPOLIS_ALLOW_CLIENT_RANDOM_SEED;
    } else {
      process.env.EVANOPOLIS_ALLOW_CLIENT_RANDOM_SEED = previous_value;
    }
    server.close();
    await once(server, "close");
  }
});

test("existing match rejects a different random seed when debug seed override is enabled", async () => {
  const previous_value = process.env.EVANOPOLIS_ALLOW_CLIENT_RANDOM_SEED;
  process.env.EVANOPOLIS_ALLOW_CLIENT_RANDOM_SEED = "1";
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client_a = await openClient(url);
    const client_b = await openClient(url);
    await waitForMessage(client_a.messages, "connection_ready", () => true);
    await waitForMessage(client_b.messages, "connection_ready", () => true);

    client_a.socket.send(
      JSON.stringify({
        type: "join_match",
        match_id: "seed-mismatch",
        client_id: "client-a",
        random_seed: "first-seed"
      })
    );
    await waitForMessage(client_a.messages, "join_accepted", () => true);

    client_b.socket.send(
      JSON.stringify({
        type: "join_match",
        match_id: "seed-mismatch",
        client_id: "client-b",
        random_seed: "second-seed"
      })
    );
    const rejection = await waitForMessage(client_b.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "random_seed_mismatch");

    client_a.socket.close();
    client_b.socket.close();
  } finally {
    if (previous_value === undefined) {
      delete process.env.EVANOPOLIS_ALLOW_CLIENT_RANDOM_SEED;
    } else {
      process.env.EVANOPOLIS_ALLOW_CLIENT_RANDOM_SEED = previous_value;
    }
    server.close();
    await once(server, "close");
  }
});

test("join_match rejects fractional JSON number player_count", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send('{"type":"join_match","match_id":"fractional","client_id":"client-a","player_count":2.5}');
    const rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "invalid_player_count"
    );
    assert.equal(rejection.reason, "invalid_player_count");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("existing match rejects a different player_count", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client_a = await openClient(url);
    const client_b = await openClient(url);
    await waitForMessage(client_a.messages, "connection_ready", () => true);
    await waitForMessage(client_b.messages, "connection_ready", () => true);

    client_a.socket.send(
      JSON.stringify({ type: "join_match", match_id: "fixed-size", client_id: "client-a", player_count: 2 })
    );
    await waitForMessage(client_a.messages, "join_accepted", (message) => message.role === "player");

    client_b.socket.send(
      JSON.stringify({ type: "join_match", match_id: "fixed-size", client_id: "client-b", player_count: 4 })
    );
    const rejection = await waitForMessage(
      client_b.messages,
      "command_rejected",
      (message) => message.reason === "player_count_mismatch"
    );
    assert.equal(rejection.reason, "player_count_mismatch");

    client_a.socket.close();
    client_b.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("new socket with an existing client_id replaces the older socket", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const first_socket = await openClient(url);
    await waitForMessage(first_socket.messages, "connection_ready", () => true);

    first_socket.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));
    const first_join = await waitForMessage(first_socket.messages, "join_accepted", () => true);
    assert.equal(first_join.player_id, "player_1");

    const replacement_socket = await openClient(url);
    await waitForMessage(replacement_socket.messages, "connection_ready", () => true);
    replacement_socket.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));

    const replaced_message = await waitForMessage(first_socket.messages, "session_replaced", () => true);
    assert.equal(replaced_message.reason, "client_id_joined_elsewhere");
    await waitForClose(first_socket);

    const replacement_join = await waitForMessage(replacement_socket.messages, "join_accepted", () => true);
    assert.equal(replacement_join.player_id, "player_1");
    const replacement_snapshot = await waitForMessage(
      replacement_socket.messages,
      "match_snapshot",
      (message) => snapshotLocalPlayer(message) === "player_1"
    );
    assert.equal(snapshotPlayerConnected(replacement_snapshot, "player_1"), true);

    replacement_socket.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("takeover does not mark the player disconnected when the old socket closes", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const first_client_a = await openClient(url);
    const client_b = await openClient(url);
    const client_c = await openClient(url);

    await waitForMessage(first_client_a.messages, "connection_ready", () => true);
    await waitForMessage(client_b.messages, "connection_ready", () => true);
    await waitForMessage(client_c.messages, "connection_ready", () => true);

    first_client_a.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));
    client_b.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-b" }));
    client_c.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-c" }));

    await waitForMessage(client_b.messages, "match_snapshot", (message) => snapshotPhase(message) === "active");

    const second_client_a = await openClient(url);
    await waitForMessage(second_client_a.messages, "connection_ready", () => true);
    second_client_a.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));

    await waitForMessage(first_client_a.messages, "session_replaced", () => true);
    await waitForClose(first_client_a);
    await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => snapshotPlayerConnected(message, "player_1") === true
    );

    await new Promise((resolve) => setTimeout(resolve, 30));
    const latest_snapshot = latestMessage(client_b.messages, "match_snapshot");
    assert.ok(latest_snapshot !== undefined);
    assert.equal(snapshotPlayerConnected(latest_snapshot, "player_1"), true);

    second_client_a.socket.close();
    client_b.socket.close();
    client_c.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("takeover sends definition only to the replacement socket", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const first_client_a = await openClient(url);
    const client_b = await openClient(url);
    const client_c = await openClient(url);

    await waitForMessage(first_client_a.messages, "connection_ready", () => true);
    await waitForMessage(client_b.messages, "connection_ready", () => true);
    await waitForMessage(client_c.messages, "connection_ready", () => true);

    first_client_a.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));
    client_b.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-b" }));
    client_c.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-c" }));

    await waitForMessage(first_client_a.messages, "match_definition", () => true);
    await waitForMessage(client_b.messages, "match_definition", () => true);
    await waitForMessage(client_c.messages, "match_definition", () => true);
    await waitForMessage(client_b.messages, "match_snapshot", (message) => snapshotPhase(message) === "active");
    const client_b_definition_count_before_takeover = countMessages(client_b.messages, "match_definition");

    const second_client_a = await openClient(url);
    await waitForMessage(second_client_a.messages, "connection_ready", () => true);
    second_client_a.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));

    await waitForMessage(first_client_a.messages, "session_replaced", () => true);
    await waitForClose(first_client_a);

    const replacement_join = await waitForMessage(second_client_a.messages, "join_accepted", () => true);
    const replacement_definition = await waitForMessage(second_client_a.messages, "match_definition", () => true);
    const replacement_snapshot = await waitForMessage(
      second_client_a.messages,
      "match_snapshot",
      (message) => snapshotLocalPlayer(message) === "player_1"
    );

    assert.equal(replacement_join.player_id, "player_1");
    assert.equal(definitionRuleset(replacement_definition), "evanopolis_v1");
    assert.equal(definitionSpaces(replacement_definition).length, 36);
    assertMessageArrivedBefore(second_client_a.messages, replacement_join, replacement_definition);
    assertMessageArrivedBefore(second_client_a.messages, replacement_definition, replacement_snapshot);

    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(countMessages(client_b.messages, "match_definition"), client_b_definition_count_before_takeover);
    assert.equal(snapshotPlayerConnected(latestSnapshot(client_b.messages), "player_1"), true);

    second_client_a.socket.close();
    client_b.socket.close();
    client_c.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("same client_id in a different match does not replace existing socket", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const demo_client = await openClient(url);
    const other_match_client = await openClient(url);

    await waitForMessage(demo_client.messages, "connection_ready", () => true);
    await waitForMessage(other_match_client.messages, "connection_ready", () => true);

    demo_client.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));
    const demo_join = await waitForMessage(demo_client.messages, "join_accepted", () => true);
    assert.equal(demo_join.player_id, "player_1");

    other_match_client.socket.send(
      JSON.stringify({ type: "join_match", match_id: "other-match", client_id: "client-a" })
    );
    const other_match_join = await waitForMessage(other_match_client.messages, "join_accepted", () => true);
    assert.equal(other_match_join.player_id, "player_1");

    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(demo_client.is_closed, false);
    assert.equal(demo_client.messages.some((message) => message.type === "session_replaced"), false);

    demo_client.socket.close();
    other_match_client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("malformed websocket JSON is rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send("{not-json");

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "invalid_json");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("non-object websocket JSON is rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(JSON.stringify([]));

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "invalid_json");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("invalid join_match fields are rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(JSON.stringify({ type: "join_match", match_id: "", client_id: "client-a" }));
    const match_rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "invalid_match_id"
    );
    assert.equal(match_rejection.reason, "invalid_match_id");

    client.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "" }));
    const client_rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "invalid_client_id"
    );
    assert.equal(client_rejection.reason, "invalid_client_id");

    client.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a", player_count: 7 }));
    const player_count_rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "invalid_player_count"
    );
    assert.equal(player_count_rejection.reason, "invalid_player_count");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("paid-room join requires rooms api configuration", async () => {
  const previous_rooms_api_url = process.env.EVANOPOLIS_ROOMS_API_URL;
  delete process.env.EVANOPOLIS_ROOMS_API_URL;
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "join_match",
        mode: "paid_room",
        match_id: "paid-demo",
        client_id: "client-a",
        auth_token: "wallet-session-jwt"
      })
    );

    const rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "rooms_api_unconfigured"
    );
    assert.equal(rejection.reason, "rooms_api_unconfigured");

    client.socket.close();
  } finally {
    if (previous_rooms_api_url === undefined) {
      delete process.env.EVANOPOLIS_ROOMS_API_URL;
    } else {
      process.env.EVANOPOLIS_ROOMS_API_URL = previous_rooms_api_url;
    }
    server.close();
    await once(server, "close");
  }
});

test("paid-room join requires auth api configuration after room hydration", async () => {
  const previous_rooms_api_url = process.env.EVANOPOLIS_ROOMS_API_URL;
  const previous_auth_api_url = process.env.EVANOPOLIS_AUTH_API_URL;
  delete process.env.EVANOPOLIS_AUTH_API_URL;
  const room_requests: string[] = [];
  const rooms_api = createServer((request, response) => {
    room_requests.push(request.url ?? "");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(publicRoomRecord("paid-demo", 4)));
  });
  rooms_api.listen(0, "127.0.0.1");
  await once(rooms_api, "listening");
  const rooms_api_address = rooms_api.address() as AddressInfo;
  process.env.EVANOPOLIS_ROOMS_API_URL = `http://127.0.0.1:${rooms_api_address.port}`;

  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "join_match",
        mode: "paid_room",
        match_id: "paid-demo",
        client_id: "client-a",
        auth_token: "wallet-session-jwt"
      })
    );

    const rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "auth_api_unconfigured"
    );
    assert.equal(rejection.reason, "auth_api_unconfigured");
    assert.deepEqual(room_requests, ["/v0/rooms/paid-demo"]);

    client.socket.close();
  } finally {
    if (previous_rooms_api_url === undefined) {
      delete process.env.EVANOPOLIS_ROOMS_API_URL;
    } else {
      process.env.EVANOPOLIS_ROOMS_API_URL = previous_rooms_api_url;
    }
    if (previous_auth_api_url === undefined) {
      delete process.env.EVANOPOLIS_AUTH_API_URL;
    } else {
      process.env.EVANOPOLIS_AUTH_API_URL = previous_auth_api_url;
    }
    server.close();
    await once(server, "close");
    rooms_api.close();
    await once(rooms_api, "close");
  }
});

test("disabled free play rejects a default join while paid admission still succeeds", async () => {
  let client: TestClient | undefined;
  const previous_rooms_api_url = process.env.EVANOPOLIS_ROOMS_API_URL;
  const previous_auth_api_url = process.env.EVANOPOLIS_AUTH_API_URL;
  const room_requests: string[] = [];
  const admission_requests: string[] = [];
  const rooms_api = createServer((request, response) => {
    room_requests.push(request.url ?? "");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(publicRoomRecord("paid-demo", 2)));
  });
  rooms_api.listen(0, "127.0.0.1");
  await once(rooms_api, "listening");
  const rooms_api_address = rooms_api.address() as AddressInfo;
  process.env.EVANOPOLIS_ROOMS_API_URL = `http://127.0.0.1:${rooms_api_address.port}`;

  const auth_api = createServer((request, response) => {
    admission_requests.push(`${request.method ?? ""} ${request.url ?? ""} ${request.headers.authorization ?? ""}`);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      admitted: true,
      player: "0x20752daFA6AbB5AF33b5073Fa2A37cD37B552985",
      gameId: "paid-demo",
      amount: "100000000000000000",
      netAmount: "98000000000000000",
      potentialReferrer: "0x0000000000000000000000000000000000000009",
      txHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      logIndex: 0,
      blockNumber: 100,
      seatIndex: 0
    }));
  });
  auth_api.listen(0, "127.0.0.1");
  await once(auth_api, "listening");
  const auth_api_address = auth_api.address() as AddressInfo;
  process.env.EVANOPOLIS_AUTH_API_URL = `http://127.0.0.1:${auth_api_address.port}`;

  const persistence = new MemoryMatchPersistence<EvanopolisMatchState>();
  const server = createMatchWebSocketServer({
    service_name: "evanopolis-game-server",
    build_version: "test",
    default_player_count: 3,
    rules: new EvanopolisRulesAdapter(),
    parse_join_configuration: parseEvanopolisJoinConfiguration,
    persistence,
    should_log_events: false
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const previous_free_play = process.env.EVANOPOLIS_ENABLE_FREE_PLAY;
  process.env.EVANOPOLIS_ENABLE_FREE_PLAY = "0";
  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(JSON.stringify({
      type: "join_match",
      match_id: "free-demo",
      client_id: "client-a"
    }));
    const rejected = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejected.reason, "free_play_disabled");
    assert.equal(persistence.matches.has("free-demo"), false);

    client.socket.send(
      JSON.stringify({
        type: "join_match",
        mode: "paid_room",
        match_id: "paid-demo",
        client_id: "client-a",
        auth_token: "wallet-session-jwt"
      })
    );

    const join = await waitForMessage(client.messages, "join_accepted", () => true);
    assert.equal(join.role, "player");
    const definition = await waitForMessage(client.messages, "match_definition", () => true);
    assert.equal(definitionField(definition, "entry_fee_tier"), "cheap");
    assert.equal(definitionField(definition, "ticket_micro"), 100_000);
    assert.equal(definitionField(definition, "admission_referral_micro_per_player"), 2_000);
    assert.equal(definitionField(definition, "game_pool_micro_per_player"), 98_000);
    assert.equal(definitionField(definition, "player_starting_balance_micro"), 78_400);
    assert.equal(definitionField(definition, "initial_jackpot_balance_micro"), 19_600);
    assert.equal(definitionField(definition, "initial_bank_reserve_micro"), 19_600);
    const snapshot = await waitForMessage(
      client.messages,
      "match_snapshot",
      (message) => snapshotPhase(message) === "waiting_for_players"
    );
    assert.equal(snapshotPlayers(snapshot).length, 2);
    assert.equal(snapshotField(snapshot, "entry_fee_tier"), "cheap");
    assert.equal(snapshotField(snapshot, "ticket_micro"), 100_000);
    assert.equal(snapshotField(snapshot, "admission_referral_micro_per_player"), 2_000);
    assert.equal(snapshotField(snapshot, "game_pool_micro_per_player"), 98_000);
    assert.equal(snapshotField(snapshot, "jackpot_balance_micro"), 19_600);
    assert.equal(snapshotField(snapshot, "bank_reserve_micro"), 19_600);
    assert.equal(snapshotField(snapshot, "referral_balance_micro"), 0);
    assert.equal(snapshotField(snapshot, "burned_eva_micro"), 0);
    assert.equal(snapshotPlayers(snapshot)[0]?.eva_balance, 0.0784);
    assert.equal(snapshotPlayers(snapshot)[0]?.eva_balance_micro, 78_400);
    assert.deepEqual(room_requests, ["/v0/rooms/paid-demo"]);
    assert.deepEqual(admission_requests, [
      "POST /payments/admission/check Bearer wallet-session-jwt"
    ]);
    assert.deepEqual(persistence.matches.get("paid-demo")?.players[0]?.admission_evidence, {
      wallet_address: "0x20752dafa6abb5af33b5073fa2a37cd37b552985",
      payment_tx_hash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      payment_log_index: 0,
      payment_block_number: 100,
      payment_amount_token_atomic: "100000000000000000",
      payment_net_amount_token_atomic: "98000000000000000",
      payment_potential_referrer: "0x0000000000000000000000000000000000000009"
    });

    client.socket.close();
  } finally {
    client?.socket.close();
    if (previous_free_play === undefined) {
      delete process.env.EVANOPOLIS_ENABLE_FREE_PLAY;
    } else {
      process.env.EVANOPOLIS_ENABLE_FREE_PLAY = previous_free_play;
    }
    if (previous_rooms_api_url === undefined) {
      delete process.env.EVANOPOLIS_ROOMS_API_URL;
    } else {
      process.env.EVANOPOLIS_ROOMS_API_URL = previous_rooms_api_url;
    }
    if (previous_auth_api_url === undefined) {
      delete process.env.EVANOPOLIS_AUTH_API_URL;
    } else {
      process.env.EVANOPOLIS_AUTH_API_URL = previous_auth_api_url;
    }
    server.close();
    await once(server, "close");
    rooms_api.close();
    await once(rooms_api, "close");
    auth_api.close();
    await once(auth_api, "close");
  }
});

test("paid-room join rejects denied admission", async () => {
  const previous_rooms_api_url = process.env.EVANOPOLIS_ROOMS_API_URL;
  const previous_auth_api_url = process.env.EVANOPOLIS_AUTH_API_URL;
  const rooms_api = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(publicRoomRecord("paid-demo", 2)));
  });
  rooms_api.listen(0, "127.0.0.1");
  await once(rooms_api, "listening");
  const rooms_api_address = rooms_api.address() as AddressInfo;
  process.env.EVANOPOLIS_ROOMS_API_URL = `http://127.0.0.1:${rooms_api_address.port}`;

  const auth_api = createServer((_request, response) => {
    response.writeHead(403, { "content-type": "application/json" });
    response.end(JSON.stringify({
      admitted: false,
      reason: "payment_not_found",
      player: "0x20752daFA6AbB5AF33b5073Fa2A37cD37B552985",
      gameId: "paid-demo",
      amount: "100000000000000000"
    }));
  });
  auth_api.listen(0, "127.0.0.1");
  await once(auth_api, "listening");
  const auth_api_address = auth_api.address() as AddressInfo;
  process.env.EVANOPOLIS_AUTH_API_URL = `http://127.0.0.1:${auth_api_address.port}`;

  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "join_match",
        mode: "paid_room",
        match_id: "paid-demo",
        client_id: "client-a",
        auth_token: "wallet-session-jwt"
      })
    );

    const rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "payment_not_found"
    );
    assert.equal(rejection.reason, "payment_not_found");

    client.socket.close();
  } finally {
    if (previous_rooms_api_url === undefined) {
      delete process.env.EVANOPOLIS_ROOMS_API_URL;
    } else {
      process.env.EVANOPOLIS_ROOMS_API_URL = previous_rooms_api_url;
    }
    if (previous_auth_api_url === undefined) {
      delete process.env.EVANOPOLIS_AUTH_API_URL;
    } else {
      process.env.EVANOPOLIS_AUTH_API_URL = previous_auth_api_url;
    }
    server.close();
    await once(server, "close");
    rooms_api.close();
    await once(rooms_api, "close");
    auth_api.close();
    await once(auth_api, "close");
  }
});

test("paid-room join rejects missing room metadata", async () => {
  const previous_rooms_api_url = process.env.EVANOPOLIS_ROOMS_API_URL;
  const rooms_api = createServer((_request, response) => {
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: false, reason: "room_not_found" }));
  });
  rooms_api.listen(0, "127.0.0.1");
  await once(rooms_api, "listening");
  const rooms_api_address = rooms_api.address() as AddressInfo;
  process.env.EVANOPOLIS_ROOMS_API_URL = `http://127.0.0.1:${rooms_api_address.port}`;

  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "join_match",
        mode: "paid_room",
        match_id: "missing-room",
        client_id: "client-a",
        auth_token: "wallet-session-jwt"
      })
    );

    const rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "room_not_found"
    );
    assert.equal(rejection.reason, "room_not_found");

    client.socket.close();
  } finally {
    if (previous_rooms_api_url === undefined) {
      delete process.env.EVANOPOLIS_ROOMS_API_URL;
    } else {
      process.env.EVANOPOLIS_ROOMS_API_URL = previous_rooms_api_url;
    }
    server.close();
    await once(server, "close");
    rooms_api.close();
    await once(rooms_api, "close");
  }
});

test("paid-room join requires an auth token", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "join_match",
        mode: "paid_room",
        match_id: "paid-demo",
        client_id: "client-a"
      })
    );

    const rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "missing_auth_token"
    );
    assert.equal(rejection.reason, "missing_auth_token");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("unknown join mode is rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "join_match",
        mode: "spectator",
        match_id: "demo",
        client_id: "client-a"
      })
    );

    const rejection = await waitForMessage(
      client.messages,
      "command_rejected",
      (message) => message.reason === "invalid_join_mode"
    );
    assert.equal(rejection.reason, "invalid_join_mode");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("invalid command payload shape is rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "request_roll",
        match_id: "demo",
        client_id: "client-a",
        player_id: "player_1",
        seen_revision: 0,
        payload: []
      })
    );

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "invalid_payload");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("invalid command type field is rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "",
        match_id: "demo",
        client_id: "client-a",
        player_id: "player_1",
        seen_revision: 0,
        payload: {}
      })
    );

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "invalid_command_type");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("invalid command seen_revision field is rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "request_roll",
        match_id: "demo",
        client_id: "client-a",
        player_id: "player_1",
        // This checks type validation: "0" is invalid because it is a string, not because of its numeric value.
        seen_revision: "0",
        payload: {}
      })
    );

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "invalid_seen_revision");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("non-integer command seen_revision field is rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "request_roll",
        match_id: "demo",
        client_id: "client-a",
        player_id: "player_1",
        seen_revision: 1.5,
        payload: {}
      })
    );

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "invalid_seen_revision");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("invalid command player_id field is rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "request_roll",
        match_id: "demo",
        client_id: "client-a",
        player_id: 1,
        seen_revision: 0,
        payload: {}
      })
    );

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "invalid_player_id");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("invalid command match_id field is rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "request_roll",
        match_id: "",
        client_id: "client-a",
        player_id: "player_1",
        seen_revision: 0,
        payload: {}
      })
    );

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "invalid_match_id");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("invalid command client_id field is rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "request_roll",
        match_id: "demo",
        client_id: "",
        player_id: "player_1",
        seen_revision: 0,
        payload: {}
      })
    );

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "invalid_client_id");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("command before join_match is rejected", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(
      JSON.stringify({
        type: "request_roll",
        match_id: "demo",
        client_id: "client-a",
        player_id: "player_1",
        seen_revision: 0,
        payload: {}
      })
    );

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "client_not_joined");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("joined socket command client id must match its bound session", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));
    await waitForMessage(client.messages, "join_accepted", () => true);

    client.socket.send(
      JSON.stringify({
        type: "request_roll",
        match_id: "demo",
        client_id: "client-b",
        player_id: "player_1",
        seen_revision: 1,
        payload: {}
      })
    );

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "session_command_mismatch");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("joined socket command match id must match its bound session", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client = await openClient(url);
    await waitForMessage(client.messages, "connection_ready", () => true);

    client.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));
    await waitForMessage(client.messages, "join_accepted", () => true);

    client.socket.send(
      JSON.stringify({
        type: "request_roll",
        match_id: "other-match",
        client_id: "client-a",
        player_id: "player_1",
        seen_revision: 1,
        payload: {}
      })
    );

    const rejection = await waitForMessage(client.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "session_command_mismatch");

    client.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("spectator command is rejected over websocket", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client_a = await openClient(url);
    const client_b = await openClient(url);
    const client_c = await openClient(url);
    const spectator = await openClient(url);

    await waitForMessage(client_a.messages, "connection_ready", () => true);
    await waitForMessage(client_b.messages, "connection_ready", () => true);
    await waitForMessage(client_c.messages, "connection_ready", () => true);
    await waitForMessage(spectator.messages, "connection_ready", () => true);

    client_a.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));
    client_b.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-b" }));
    client_c.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-c" }));
    spectator.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "spectator-a" }));

    const spectator_join = await waitForMessage(spectator.messages, "join_accepted", () => true);
    assert.equal(spectator_join.role, "spectator");
    await waitForMessage(spectator.messages, "match_snapshot", (message) => snapshotPhase(message) === "active");

    spectator.socket.send(
      JSON.stringify({
        type: "request_roll",
        match_id: "demo",
        client_id: "spectator-a",
        player_id: "player_1",
        seen_revision: 4,
        payload: {}
      })
    );

    const rejection = await waitForMessage(spectator.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "client_player_mismatch");

    spectator.socket.close();
    client_a.socket.close();
    client_b.socket.close();
    client_c.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("rejected gameplay command does not broadcast match_event", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client_a = await openClient(url);
    const client_b = await openClient(url);
    const client_c = await openClient(url);

    await waitForMessage(client_a.messages, "connection_ready", () => true);
    await waitForMessage(client_b.messages, "connection_ready", () => true);
    await waitForMessage(client_c.messages, "connection_ready", () => true);

    client_a.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));
    client_b.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-b" }));
    client_c.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-c" }));

    await waitForMessage(client_a.messages, "match_snapshot", (message) => snapshotPhase(message) === "active");
    const event_count_before_rejection = countMessages(client_a.messages, "match_event");

    client_a.socket.send(
      JSON.stringify({
        type: "request_unknown_action",
        match_id: "demo",
        client_id: "client-a",
        player_id: "player_1",
        seen_revision: 3,
        payload: {}
      })
    );

    const rejection = await waitForMessage(client_a.messages, "command_rejected", () => true);
    assert.equal(rejection.reason, "unknown_command");

    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(countMessages(client_a.messages, "match_event"), event_count_before_rejection);
    assert.equal(countMessages(client_b.messages, "match_event"), 0);

    client_a.socket.close();
    client_b.socket.close();
    client_c.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("player disconnect broadcasts disconnected status to remaining clients", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client_a = await openClient(url);
    const client_b = await openClient(url);
    const client_c = await openClient(url);

    await waitForMessage(client_a.messages, "connection_ready", () => true);
    await waitForMessage(client_b.messages, "connection_ready", () => true);
    await waitForMessage(client_c.messages, "connection_ready", () => true);

    client_a.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));
    client_b.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-b" }));
    client_c.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-c" }));

    await waitForMessage(client_b.messages, "match_snapshot", (message) => snapshotPhase(message) === "active");

    client_a.socket.close();

    const disconnect_snapshot = await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => snapshotPlayerConnected(message, "player_1") === false
    );

    assert.equal(snapshotPlayerConnected(disconnect_snapshot, "player_2"), true);

    client_b.socket.close();
    client_c.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("player reconnect broadcasts connected status to remaining clients", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client_a = await openClient(url);
    const client_b = await openClient(url);
    const client_c = await openClient(url);

    await waitForMessage(client_a.messages, "connection_ready", () => true);
    await waitForMessage(client_b.messages, "connection_ready", () => true);
    await waitForMessage(client_c.messages, "connection_ready", () => true);

    client_a.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));
    client_b.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-b" }));
    client_c.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-c" }));

    await waitForMessage(client_b.messages, "match_snapshot", (message) => snapshotPhase(message) === "active");

    client_a.socket.close();
    await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => snapshotPlayerConnected(message, "player_1") === false
    );

    const reconnected_client_a = await openClient(url);
    await waitForMessage(reconnected_client_a.messages, "connection_ready", () => true);
    reconnected_client_a.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));

    const reconnect_snapshot = await waitForMessage(
      client_b.messages,
      "match_snapshot",
      (message) => snapshotPlayerConnected(message, "player_1") === true
    );

    assert.equal(snapshotPlayerConnected(reconnect_snapshot, "player_2"), true);

    reconnected_client_a.socket.close();
    client_b.socket.close();
    client_c.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("spectator reconnects to the same spectator seat", async () => {
  const server = createHealthServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const url = `ws://127.0.0.1:${address.port}/match`;
    const client_a = await openClient(url);
    const client_b = await openClient(url);
    const client_c = await openClient(url);
    const first_spectator = await openClient(url);

    await waitForMessage(client_a.messages, "connection_ready", () => true);
    await waitForMessage(client_b.messages, "connection_ready", () => true);
    await waitForMessage(client_c.messages, "connection_ready", () => true);
    await waitForMessage(first_spectator.messages, "connection_ready", () => true);

    client_a.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-a" }));
    client_b.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-b" }));
    client_c.socket.send(JSON.stringify({ type: "join_match", match_id: "demo", client_id: "client-c" }));
    first_spectator.socket.send(
      JSON.stringify({ type: "join_match", match_id: "demo", client_id: "spectator-a" })
    );

    const first_join = await waitForMessage(first_spectator.messages, "join_accepted", () => true);
    assert.equal(first_join.role, "spectator");
    assert.equal(first_join.spectator_id, "spectator_1");

    await waitForMessage(
      client_a.messages,
      "match_snapshot",
      (message) => maybeSnapshotSpectatorConnected(message, "spectator_1") === true
    );

    first_spectator.socket.close();
    await waitForMessage(
      client_a.messages,
      "match_snapshot",
      (message) => maybeSnapshotSpectatorConnected(message, "spectator_1") === false
    );

    const reconnected_spectator = await openClient(url);
    await waitForMessage(reconnected_spectator.messages, "connection_ready", () => true);
    reconnected_spectator.socket.send(
      JSON.stringify({ type: "join_match", match_id: "demo", client_id: "spectator-a" })
    );

    const reconnect_join = await waitForMessage(reconnected_spectator.messages, "join_accepted", () => true);
    assert.equal(reconnect_join.role, "spectator");
    assert.equal(reconnect_join.spectator_id, "spectator_1");

    const reconnect_snapshot = await waitForMessage(
      client_a.messages,
      "match_snapshot",
      (message) => maybeSnapshotSpectatorConnected(message, "spectator_1") === true
    );
    assert.equal(snapshotSpectatorConnected(reconnect_snapshot, "spectator_1"), true);

    reconnected_spectator.socket.close();
    client_a.socket.close();
    client_b.socket.close();
    client_c.socket.close();
  } finally {
    server.close();
    await once(server, "close");
  }
});

async function openClient(url: string): Promise<TestClient> {
  const socket = new WebSocket(url);
  const messages: ReceivedMessage[] = [];
  const client: TestClient = {
    socket,
    messages,
    is_closed: false
  };
  socket.on("message", (data) => {
    messages.push(JSON.parse(data.toString()) as ReceivedMessage);
  });
  socket.on("close", () => {
    client.is_closed = true;
  });
  await once(socket, "open");
  return client;
}

function createPersistentTestServer(
  persistence: MatchPersistence<EvanopolisMatchState>,
  turn_timeout_ms?: number
) {
  return createMatchWebSocketServer({
    service_name: "evanopolis-game-server",
    build_version: "test",
    default_player_count: 2,
    rules: new EvanopolisRulesAdapter(),
    parse_join_configuration: async (message) => ({
      player_count: Number(message.player_count ?? 2),
      join_mode: "free_play"
    }),
    persistence,
    ...(turn_timeout_ms === undefined ? {} : { turn_timeout_ms }),
    should_log_events: false
  });
}

function settlementApiMatch(
  match_id: string,
  phase: "active" | "finished"
): PersistedMatch<EvanopolisMatchState> {
  return {
    format_version: 8,
    match_id,
    join_mode: "free_play",
    player_count: 2,
    phase,
    revision: 7,
    state: new EvanopolisRulesAdapter().createInitialState(match_id, 2),
    players: [],
    spectators: [],
    recent_events: [],
    turn_deadline_at: null
  };
}

function publicRoomRecord(game_id: string, player_count: 2 | 3 | 4): Record<string, unknown> {
  return {
    game_id,
    creator_display_name: "Test Host",
    entry_fee_tier: "cheap",
    entry_fee_amount: "100000000000000000",
    player_count,
    created_at: "2026-09-17T12:00:00.000Z",
    expires_at: "2026-09-18T12:00:00.000Z"
  };
}

async function waitForClose(client: TestClient): Promise<void> {
  const started_at = Date.now();
  while (Date.now() - started_at < 1000) {
    if (client.is_closed) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("Timed out waiting for socket close");
}

function latestMessage(messages: ReceivedMessage[], type: string): ReceivedMessage | undefined {
  return messages.filter((message) => message.type === type).at(-1);
}

function latestSnapshot(messages: ReceivedMessage[]): ReceivedMessage {
  const snapshot = latestMessage(messages, "match_snapshot");
  assert.ok(snapshot !== undefined);
  return snapshot;
}

function countMessages(messages: ReceivedMessage[], type: string): number {
  return messages.filter((message) => message.type === type).length;
}

async function waitForMessage(
  messages: ReceivedMessage[],
  type: string,
  predicate: (message: ReceivedMessage) => boolean,
  timeout_ms = 1_000
): Promise<ReceivedMessage> {
  const started_at = Date.now();
  while (Date.now() - started_at < timeout_ms) {
    const message = messages.find((candidate) => candidate.type === type && predicate(candidate));
    if (message !== undefined) {
      return message;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`Timed out waiting for ${type}; received ${JSON.stringify(messages)}`);
}

function snapshotPhase(message: ReceivedMessage): string {
  return snapshotField(message, "phase") as string;
}

function snapshotRevision(message: ReceivedMessage): number {
  return snapshotField(message, "revision") as number;
}

function snapshotDiceTotal(message: ReceivedMessage): number {
  const dice = snapshotField(message, "dice") as { total: number } | null;
  assert.ok(dice !== null);
  return dice.total;
}

function snapshotAvailableActions(message: ReceivedMessage): string[] {
  return snapshotField(message, "available_actions") as string[];
}

function snapshotPlayers(message: ReceivedMessage): {
  player_id: string;
  eva_balance?: number;
  eva_balance_micro?: number;
}[] {
  return snapshotField(message, "players") as {
    player_id: string;
    eva_balance?: number;
    eva_balance_micro?: number;
  }[];
}

function snapshotActivePlayer(message: ReceivedMessage): string {
  return snapshotField(message, "active_player_id") as string;
}

function snapshotHasField(message: ReceivedMessage, field: string): boolean {
  const snapshot = message.snapshot;
  assert.equal(typeof snapshot, "object");
  assert.notEqual(snapshot, null);
  return Object.hasOwn(snapshot as Record<string, unknown>, field);
}

function definitionRuleset(message: ReceivedMessage): string {
  return definitionField(message, "ruleset_id") as string;
}

function definitionSpaces(message: ReceivedMessage): { space_id: string }[] {
  return definitionField(message, "spaces") as { space_id: string }[];
}

function definitionField(message: ReceivedMessage, field: string): unknown {
  const definition = message.definition;
  assert.equal(typeof definition, "object");
  assert.notEqual(definition, null);
  return (definition as Record<string, unknown>)[field];
}

function matchEventType(message: ReceivedMessage): string {
  return matchEventField(message, "type") as string;
}

function matchEventField(message: ReceivedMessage, field: string): unknown {
  const event = message.event;
  assert.equal(typeof event, "object");
  assert.notEqual(event, null);
  return (event as Record<string, unknown>)[field];
}

function assertEventArrivedBeforeSnapshot(
  messages: ReceivedMessage[],
  event: ReceivedMessage,
  snapshot: ReceivedMessage
): void {
  assertMessageArrivedBefore(messages, event, snapshot);
}

function assertMessageArrivedBefore(
  messages: ReceivedMessage[],
  earlier_message: ReceivedMessage,
  later_message: ReceivedMessage
): void {
  assert.ok(messages.indexOf(earlier_message) >= 0);
  assert.ok(messages.indexOf(later_message) >= 0);
  assert.ok(messages.indexOf(earlier_message) < messages.indexOf(later_message));
}

function snapshotLocalPlayer(message: ReceivedMessage): string {
  return snapshotField(message, "local_player_id") as string;
}

function snapshotPlayerConnected(message: ReceivedMessage, player_id: string): boolean {
  const players = snapshotField(message, "players") as { player_id: string; connected: boolean }[];
  const player = players.find((candidate) => candidate.player_id === player_id);
  assert.ok(player !== undefined);
  return player.connected;
}

function snapshotSpectatorConnected(message: ReceivedMessage, spectator_id: string): boolean {
  const spectator = snapshotSpectator(message, spectator_id);
  assert.ok(spectator !== undefined);
  return spectator.connected;
}

function maybeSnapshotSpectatorConnected(message: ReceivedMessage, spectator_id: string): boolean | undefined {
  return snapshotSpectator(message, spectator_id)?.connected;
}

function snapshotSpectator(
  message: ReceivedMessage,
  spectator_id: string
): { spectator_id: string; connected: boolean } | undefined {
  const spectators = snapshotField(message, "spectators") as { spectator_id: string; connected: boolean }[];
  return spectators.find((candidate) => candidate.spectator_id === spectator_id);
}

function snapshotField(message: ReceivedMessage, field: string): unknown {
  const snapshot = message.snapshot;
  assert.equal(typeof snapshot, "object");
  assert.notEqual(snapshot, null);
  return (snapshot as Record<string, unknown>)[field];
}
