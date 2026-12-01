import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyReleaseDeployment } from "../verify-release-deployment.mjs";

test("records health, build, assets, and websocket protocol evidence", async () => {
  const responses = new Map([
    ["https://auth.example/health", json({ ok: true })],
    ["https://rooms.example/healthz", json({ ok: true })],
    ["https://game.example/health", json({
      ok: true,
      service: "evanopolis-game-server",
      version: "release123"
    })],
    ["https://play.example/", text("Version release123")],
    ["https://play.example/game/index.html", text('{"mainPack":"index-release123.pck"}')],
    ["https://play.example/game/index.js", text("javascript")],
    ["https://play.example/game/index.wasm", text("wasm")],
    ["https://play.example/game/index-release123.pck", text("pack")]
  ]);
  const evidence = await verifyReleaseDeployment({
    web_url: "https://play.example",
    auth_url: "https://auth.example",
    rooms_url: "https://rooms.example",
    game_url: "https://game.example",
    expected_build_version: "release123"
  }, {
    fetch_impl: async (url) => responses.get(url) ?? new Response("missing", { status: 404 }),
    websocket_factory: (url) => new FakeWebSocket(url)
  });
  assert.equal(evidence.expected_build_version, "release123");
  assert.equal(evidence.checks.length, 8);
  assert.equal(evidence.checks.every((entry) => entry.passed), true);
  assert.equal(evidence.checks.at(-1).target, "wss://game.example/match");
});

test("rejects a game server with a different build", async () => {
  const responses = validResponses();
  responses.set("https://game.example/health", json({
    ok: true,
    service: "evanopolis-game-server",
    version: "wrong"
  }));
  await assert.rejects(
    verifyReleaseDeployment({
      web_url: "https://play.example",
      auth_url: "https://auth.example",
      rooms_url: "https://rooms.example",
      game_url: "https://game.example",
      expected_build_version: "expected"
    }, {
      fetch_impl: async (url) => responses.get(url) ?? new Response("missing", { status: 404 }),
      websocket_factory: (url) => new FakeWebSocket(url)
    }),
    /release_deployment_verification_failed/
  );
});

function validResponses() {
  return new Map([
    ["https://auth.example/health", json({ ok: true })],
    ["https://rooms.example/healthz", json({ ok: true })],
    ["https://game.example/health", json({
      ok: true,
      service: "evanopolis-game-server",
      version: "expected"
    })],
    ["https://play.example/", text("Version expected")],
    ["https://play.example/game/index.html", text('{"mainPack":"index-expected.pck"}')],
    ["https://play.example/game/index.js", text("javascript")],
    ["https://play.example/game/index.wasm", text("wasm")],
    ["https://play.example/game/index-expected.pck", text("pack")]
  ]);
}

class FakeWebSocket extends EventTarget {
  constructor(url) {
    super();
    this.url = url;
    queueMicrotask(() => this.dispatchEvent(new Event("open")));
  }

  send(payload) {
    const request = JSON.parse(payload);
    const event = new Event("message");
    Object.defineProperty(event, "data", {
      value: JSON.stringify({
        type: "match_presence",
        match_id: request.match_id,
        exists: false
      })
    });
    queueMicrotask(() => this.dispatchEvent(event));
  }

  close() {}
}

function json(value) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

function text(value) {
  return new Response(value, { status: 200 });
}
