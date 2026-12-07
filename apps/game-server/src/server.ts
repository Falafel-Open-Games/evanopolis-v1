import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describeEvanopolisAcceptedCommand } from "./evanopolis-rules/debug-logs.js";
import { EvanopolisRulesAdapter } from "./evanopolis-rules/evanopolis-rules-adapter.js";
import type { EvanopolisMatchState } from "./evanopolis-rules/evanopolis-state.js";
import { parseEvanopolisJoinConfiguration } from "./evanopolis-rules/room-options.js";
import { buildSettlementEvidence } from "./evanopolis-rules/settlement-evidence.js";
import { PostgresMatchPersistence } from "./multiplayer-core/postgres-match-persistence.js";
import { createMatchWebSocketServer } from "./multiplayer-core/websocket-server.js";

const DefaultPort = 8788;
const DefaultHost = "127.0.0.1";
const DefaultPlayerCount = 3;
const ShouldLogServerEvents = process.env.EVANOPOLIS_SERVER_LOGS !== "0";
const BuildVersion = readBuildVersion();

export function createHealthServer() {
  const match_database_url = process.env.EVANOPOLIS_MATCH_DATABASE_URL?.trim();
  const persistence = match_database_url === undefined || match_database_url === ""
    ? undefined
    : new PostgresMatchPersistence<EvanopolisMatchState>(match_database_url);
  return createMatchWebSocketServer({
    service_name: "evanopolis-game-server",
    build_version: BuildVersion,
    default_player_count: DefaultPlayerCount,
    rules: new EvanopolisRulesAdapter(),
    parse_join_configuration: parseEvanopolisJoinConfiguration,
    describe_accepted_command: describeEvanopolisAcceptedCommand,
    should_log_events: ShouldLogServerEvents,
    settlement_api_token: process.env.EVANOPOLIS_SETTLEMENT_API_TOKEN?.trim(),
    build_settlement_evidence: (persisted) => {
      const envelope = buildSettlementEvidence(persisted);
      return envelope === undefined ? undefined : { ...envelope };
    },
    ...(persistence === undefined ? {} : { persistence })
  });
}

function readBuildVersion(): string {
  const environment_version = process.env.EVANOPOLIS_BUILD_VERSION?.trim();
  if (environment_version !== undefined && environment_version !== "") {
    return environment_version;
  }

  const module_dir = dirname(fileURLToPath(import.meta.url));
  const candidate_paths = [
    resolve(process.cwd(), "BUILD_VERSION"),
    resolve(process.cwd(), "../../BUILD_VERSION"),
    resolve(module_dir, "../../../BUILD_VERSION")
  ];
  for (const candidate_path of candidate_paths) {
    if (!existsSync(candidate_path)) {
      continue;
    }

    const version = readFileSync(candidate_path, "utf8").trim();
    if (version !== "") {
      return version;
    }
  }

  return "unknown";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number.parseInt(process.env.PORT ?? `${DefaultPort}`, 10);
  const host = process.env.HOST ?? DefaultHost;
  const server = createHealthServer();
  await server.recoverActiveMatches();
  server.listen(port, host, () => {
    console.log(`evanopolis-game-server listening on http://${host}:${port}`);
  });
}
