default:
    just --list

# Install TypeScript game-server dependencies.
game-server-install:
    npm install --prefix apps/game-server

# Type-check and compile the TypeScript game server.
game-server-build:
    npm run build --prefix apps/game-server

# Build and run the TypeScript game-server HTTP process.
game-server-serve:
    #!/usr/bin/env bash
    set -euo pipefail
    if [[ -f .env ]]; then
        set -a
        source .env
        set +a
    fi
    export EVANOPOLIS_ALLOW_CLIENT_RANDOM_SEED="${EVANOPOLIS_ALLOW_CLIENT_RANDOM_SEED:-1}"
    npm run serve --prefix apps/game-server

# Build the game-server Docker image.
game-server-docker-build:
    docker build -f deploy/docker/game-server/Dockerfile -t evanopolis-v1-game-server .

# Deploy the staging game-server Fly app.
game-server-fly-deploy:
    flyctl deploy -c deploy/fly/game-server/fly.toml --ha=false

# Smoke-check a local or deployed game-server URL.
game-server-smoke url="http://127.0.0.1:8788":
    deploy/fly/game-server/smoke-check.sh {{url}}

# Smoke-check the staging game-server Fly app.
game-server-smoke-staging:
    deploy/fly/game-server/smoke-check.sh https://evanopolis-v1-game-server-staging.fly.dev

# Run the TypeScript game-server test suite.
game-server-test:
    npm test --prefix apps/game-server

# Run the game-server WebSocket integration test.
game-server-test-integration:
    npm run test:integration --prefix apps/game-server

# Install TypeScript rooms-api dependencies.
rooms-api-install:
    npm install --prefix apps/rooms-api

# Type-check and compile the Rooms API.
rooms-api-build:
    npm run build --prefix apps/rooms-api

# Run the Rooms API locally.
rooms-api-serve:
    ROOMS_API_VERBOSE_LOGS=1 ALLOWED_ORIGINS=http://127.0.0.1:4173,http://localhost:4173,https://evanopolis-wrapper-local.falafel.com.br AUTH_BASE_URL=http://127.0.0.1:3000 npm start --prefix apps/rooms-api

# Build the Rooms API Docker image.
rooms-api-docker-build:
    docker build -f deploy/docker/rooms-api/Dockerfile -t evanopolis-v1-rooms-api .

# Deploy the staging Rooms API Fly app.
rooms-api-fly-deploy:
    flyctl deploy -c deploy/fly/rooms-api/fly.toml --ha=false

# Smoke-check a local or deployed Rooms API URL.
rooms-api-smoke url="http://127.0.0.1:3001":
    deploy/fly/rooms-api/smoke-check.sh {{url}}

# Smoke-check the staging Rooms API Fly app.
rooms-api-smoke-staging:
    deploy/fly/rooms-api/smoke-check.sh https://evanopolis-v1-rooms-api-staging.fly.dev

# Run the Rooms API test suite.
rooms-api-test:
    npm test --prefix apps/rooms-api

# Restore Godot material tweaks that can be clobbered by GLB reimports.
restore-godot-materials:
    bash scripts/restore-godot-materials.sh

# Run the server-connected Godot scene long enough to catch script errors.
godot-server-client-check:
    godot --headless --path godot --scene res://game/bootstrap-main.tscn --quit-after 2 --log-file /tmp/evanopolis-godot-bootstrap.log -- --client-scene=server-client --no-auto-join
    godot --headless --path godot --scene res://game/server-client-main.tscn --quit-after 2 --log-file /tmp/evanopolis-godot-server-client.log -- --no-auto-join

# Run focused headless GDScript tests.
godot-test:
    godot --headless --editor --path godot --quit --log-file /tmp/evanopolis-godot-import.log
    godot --headless --path godot --script res://test/game_server_config_test.gd --log-file /tmp/evanopolis-godot-config-test.log
    godot --headless --path godot --script res://test/pawn_cluster_layout_test.gd --log-file /tmp/evanopolis-godot-pawn-layout-test.log
    godot --headless --path godot --script res://test/jackpot_presenter_test.gd --log-file /tmp/evanopolis-godot-jackpot-presenter-test.log
    godot --headless --path godot --script res://test/final_results_presenter_test.gd --log-file /tmp/evanopolis-godot-final-results-presenter-test.log
    godot --headless --path godot --script res://test/card_panel_server_client_test.gd --log-file /tmp/evanopolis-godot-card-panel-test.log -- --no-auto-join

# Launch local Godot clients into the same fresh match.
godot-server-client-match player_count="2" server_url="ws://127.0.0.1:8788/match" language="en":
    #!/usr/bin/env bash
    set -euo pipefail
    player_count='{{player_count}}'
    if [[ ! "${player_count}" =~ ^[2-6]$ ]]; then
        echo "player_count must be 2 through 6" >&2
        exit 1
    fi
    match_id="demo-$(date +%H%M%S)"
    server_url='{{server_url}}'
    language='{{language}}'
    echo "Launching ${player_count} Godot clients"
    echo "  server: ${server_url}"
    echo "  match:  ${match_id}"
    client_suffixes=(a b c d e f)
    for client_index in $(seq 0 "$((player_count - 1))"); do
        client_suffix="${client_suffixes[client_index]}"
        client_id="godot-client-${client_suffix}-${match_id}"
        echo "  client: ${client_id}"
        godot \
            --path godot \
            --scene res://game/server-client-main.tscn \
            -- \
            --server-url="${server_url}" \
            --match-id="${match_id}" \
            --client-id="${client_id}" \
            --player-count="${player_count}" \
            --language="${language}" &
    done
    wait

# Launch three local Godot clients into the same fresh match.
godot-server-client-three server_url="ws://127.0.0.1:8788/match" language="en":
    just godot-server-client-match 3 "{{server_url}}" "{{language}}"

# Export the Godot Web build used by the web wrapper.
godot-web-export:
    godot --headless --path godot --export-release Web ../apps/web-wrapper/game/index.html --quit --log-file /tmp/evanopolis-godot-export-wrapper.log
    python3 scripts/cache-bust-godot-web-export.py

# Package an already-exported wrapper as a versioned web release bundle.
package-web-release version revision output_dir="dist":
    scripts/package-web-release.sh "{{version}}" "{{revision}}" "{{output_dir}}"

# Refuse a release when duplicated immutable auth pins have drifted.
verify-release-pins:
    scripts/verify-release-pins.sh

# Validate the versioned external settlement consumer reference.
settlement-consumer-test:
    npm test --prefix examples/settlement-consumer

# Validate the executable deployment evidence checker.
release-deployment-verifier-test:
    node --test scripts/test/verify-release-deployment.test.mjs

# Verify one deployed release and write machine-readable evidence.
verify-release-deployment web_url auth_url rooms_url game_url build_version output="release-deployment-evidence.json":
    node scripts/verify-release-deployment.mjs "{{web_url}}" "{{auth_url}}" "{{rooms_url}}" "{{game_url}}" "{{build_version}}" "{{output}}"

# Serve the static web wrapper review page.
serve-web-wrapper:
    python3 -m http.server 4173

# Sync the review wrapper version label to the current jj change id.
sync-review-version:
    bash scripts/sync-review-version.sh
