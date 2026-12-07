import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../room-entry.js", import.meta.url), "utf8");

test("wrapper entry points load the public config and do not use retired Fly.io services", () => {
  for (const [page, script] of [
    ["room-entry", "room-entry"],
    ["paid-client", "paid-client"],
    ["free-entry", "free-entry"],
    ["free-client", "free-client"],
    ["server-client", "server-client-launcher"],
    ["server-debug", "server-debug"],
  ]) {
    const html = readFileSync(new URL(`../${page}.html`, import.meta.url), "utf8");
    const js = readFileSync(new URL(`../${script}.js`, import.meta.url), "utf8");
    assert.match(html, new RegExp(`runtime-config\\.js"[\\s\\S]*${script}\\.js`));
    assert.doesNotMatch(js, /(?:evanopolis-v1-(?:rooms-api|game-server)-staging|tabletop-auth)\.fly\.dev/);
  }
  assert.doesNotMatch(source, /const Payment\w+Address = "0x[\da-f]{40}"/i);
});

test("AWS-generated settings supply the deployed endpoints and payment contracts", (t) => {
  const output = mkdtempSync(join(tmpdir(), "evanopolis-web-config-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const generator = fileURLToPath(new URL("../../../deploy/aws/quickstart/write-web-config.sh", import.meta.url));
  const env = {
    ...process.env,
    ROOMS_DOMAIN: "rooms.example.test",
    AUTH_DOMAIN: "auth.example.test",
    GAME_DOMAIN: "game.example.test",
    CHAIN_ID: "421614",
    PAYMENT_TOKEN_ADDRESS: `0x${"11".repeat(20)}`,
    PAYMENT_HANDLER_ADDRESS: `0x${"22".repeat(20)}`,
    PAYMENT_ADAPTER_ADDRESS: `0x${"33".repeat(20)}`,
  };
  execFileSync("bash", [generator, output], { env });
  const context = { window: { location: { hostname: "play.example.test" } } };
  runInNewContext(readFileSync(join(output, "runtime-config.js"), "utf8"), context);
  const entryDefaults = source.slice(
    source.indexOf("function defaultRoomsApiUrl()"),
    source.indexOf("function normalizedPlayerCount("),
  );
  const gameDefault = source.slice(
    source.indexOf("function defaultGameServerUrl()"),
    source.indexOf("function generatedClientId()"),
  );
  runInNewContext(`const LocalTunnelHostname = "unused.example.test"; ${entryDefaults}${gameDefault}`, context);
  assert.equal(context.defaultRoomsApiUrl(), "https://rooms.example.test");
  assert.equal(context.defaultAuthApiUrl(), "https://auth.example.test");
  assert.equal(context.defaultGameServerUrl(), "wss://game.example.test/match");
  const { payment } = context.EvanopolisConfig;
  assert.equal(payment.chainId, env.CHAIN_ID);
  assert.equal(payment.tokenAddress, env.PAYMENT_TOKEN_ADDRESS);
  assert.equal(payment.handlerAddress, env.PAYMENT_HANDLER_ADDRESS);
  assert.equal(payment.adapterAddress, env.PAYMENT_ADAPTER_ADDRESS);

  context.EvanopolisConfig = {};
  assert.equal(context.defaultGameServerUrl(), "");
  context.window.location.hostname = "localhost";
  assert.equal(context.defaultRoomsApiUrl(), "http://localhost:3001");
  assert.equal(context.defaultAuthApiUrl(), "http://localhost:3000");
  assert.equal(context.defaultGameServerUrl(), "ws://127.0.0.1:8788/match");
  assert.throws(() => execFileSync("bash", [generator, output], {
    env: { ...env, PAYMENT_HANDLER_ADDRESS: "" },
    stdio: "pipe",
  }), /PAYMENT_HANDLER_ADDRESS must be a nonzero contract address/);
});

test("room entry accepts explicit endpoints and carries the game server into paid launch", () => {
  assert.match(source, /pageParams\.get\("rooms_api_url"\) \|\| defaultRoomsApiUrl\(\)/);
  assert.match(source, /pageParams\.get\("auth_api_url"\) \|\| defaultAuthApiUrl\(\)/);
  assert.match(source, /const serverUrl = pageParams\.get\("server_url"\) \|\| defaultGameServerUrl\(\)/);
  assert.match(source, /launchParams\.set\("server_url", serverUrl\)/);
});
