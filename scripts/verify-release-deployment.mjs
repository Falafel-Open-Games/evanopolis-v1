#!/usr/bin/env node

import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export async function verifyReleaseDeployment(config, dependencies = {}) {
  const fetchImpl = dependencies.fetch_impl ?? fetch;
  const websocketFactory = dependencies.websocket_factory ?? ((url) => new WebSocket(url));
  const checks = [];

  const auth = await fetchChecked(fetchImpl, `${withoutSlash(config.auth_url)}/health`);
  checks.push(check("auth_health", auth.response.status === 200, auth.url));

  const rooms = await fetchJson(fetchImpl, `${withoutSlash(config.rooms_url)}/healthz`);
  checks.push(check("rooms_health", rooms.body.ok === true, rooms.url));

  const game = await fetchJson(fetchImpl, `${withoutSlash(config.game_url)}/health`);
  checks.push(check(
    "game_health",
    game.body.ok === true
      && game.body.service === "evanopolis-game-server"
      && game.body.version === config.expected_build_version,
    game.url,
    { reported_version: game.body.version }
  ));

  const webRoot = await fetchText(fetchImpl, `${withoutSlash(config.web_url)}/`);
  checks.push(check(
    "web_build_version",
    webRoot.body.includes(`Version ${config.expected_build_version}`),
    webRoot.url
  ));

  const gameIndexUrl = `${withoutSlash(config.web_url)}/game/index.html`;
  const gameIndex = await fetchText(fetchImpl, gameIndexUrl);
  const packMatch = gameIndex.body.match(/"mainPack"\s*:\s*"([A-Za-z0-9_.-]+\.pck)"/);
  if (packMatch === null) {
    throw new Error("web_game_index_missing_versioned_pack");
  }
  for (const asset of ["index.js", "index.wasm", packMatch[1]]) {
    const assetUrl = `${withoutSlash(config.web_url)}/game/${asset}`;
    const response = await fetchChecked(fetchImpl, assetUrl);
    checks.push(check(`web_asset:${asset}`, response.response.status === 200, assetUrl));
  }

  const websocketUrl = `${toWebSocket(config.game_url)}/match`;
  await inspectMissingMatch(websocketFactory, websocketUrl);
  checks.push(check("game_websocket_protocol", true, websocketUrl));

  if (checks.some((entry) => !entry.passed)) {
    throw new Error("release_deployment_verification_failed");
  }
  return {
    schema_version: 1,
    verified_at_utc: new Date().toISOString(),
    expected_build_version: config.expected_build_version,
    checks
  };
}

async function inspectMissingMatch(websocketFactory, url) {
  const matchId = `release-health-${Date.now()}`;
  await new Promise((resolve, reject) => {
    const socket = websocketFactory(url);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error("websocket_verification_timeout"));
    }, 10_000);
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ type: "inspect_match", match_id: matchId }));
    });
    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (
        message.type === "match_presence"
        && message.match_id === matchId
        && message.exists === false
      ) {
        clearTimeout(timer);
        socket.close();
        resolve();
      }
    });
    socket.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("websocket_verification_error"));
    });
  });
}

async function fetchJson(fetchImpl, url) {
  const result = await fetchChecked(fetchImpl, url);
  return { ...result, body: await result.response.json() };
}

async function fetchText(fetchImpl, url) {
  const result = await fetchChecked(fetchImpl, url);
  return { ...result, body: await result.response.text() };
}

async function fetchChecked(fetchImpl, url) {
  const response = await fetchImpl(url, { redirect: "error" });
  if (!response.ok) {
    throw new Error(`release_check_http_${response.status}:${url}`);
  }
  return { url, response };
}

function check(name, passed, target, details = {}) {
  return { name, passed, target, ...details };
}

function withoutSlash(value) {
  return value.replace(/\/$/, "");
}

function toWebSocket(value) {
  const url = new URL(value);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return withoutSlash(url.toString());
}

async function main() {
  if (process.argv.length !== 8) {
    console.error(
      "usage: verify-release-deployment.mjs <web-url> <auth-url> <rooms-url> <game-url> <expected-build-version> <output-json>"
    );
    process.exitCode = 2;
    return;
  }
  const [webUrl, authUrl, roomsUrl, gameUrl, expectedBuildVersion, output] = process.argv.slice(2);
  const evidence = await verifyReleaseDeployment({
    web_url: webUrl,
    auth_url: authUrl,
    rooms_url: roomsUrl,
    game_url: gameUrl,
    expected_build_version: expectedBuildVersion
  });
  await writeFile(output, `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 });
  console.log(`Release deployment verified. Evidence written to ${output}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
