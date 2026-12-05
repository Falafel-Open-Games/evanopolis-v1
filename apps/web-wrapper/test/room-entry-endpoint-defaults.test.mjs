import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../room-entry.js", import.meta.url), "utf8");

test("room entry does not fall back to retired Fly.io services", () => {
  assert.doesNotMatch(source, /(?:evanopolis-v1-(?:rooms-api|game-server)-staging|tabletop-auth)\\.fly\\.dev/);
});

test("room entry keeps explicit API URL configuration", () => {
  assert.match(source, /pageParams\\.get\\("rooms_api_url"\\)/);
  assert.match(source, /pageParams\\.get\\("auth_api_url"\\)/);
});
