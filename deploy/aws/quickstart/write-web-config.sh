#!/usr/bin/env bash

set -euo pipefail

web_dir="${1:?Specify the extracted web directory}"

# Only these public values are written to the browser bundle.
for variable in ROOMS_DOMAIN AUTH_DOMAIN GAME_DOMAIN; do
    if [[ ! "${!variable:-}" =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ ]]; then
        echo "${variable} must be a DNS hostname." >&2
        exit 1
    fi
done
if [[ ! "${CHAIN_ID:-}" =~ ^[1-9][0-9]*$ ]]; then
    echo "CHAIN_ID must be a positive chain ID." >&2
    exit 1
fi
for variable in PAYMENT_TOKEN_ADDRESS PAYMENT_HANDLER_ADDRESS PAYMENT_ADAPTER_ADDRESS; do
    if [[ ! "${!variable:-}" =~ ^0x[0-9a-fA-F]{40}$ || "${!variable}" == 0x0000000000000000000000000000000000000000 ]]; then
        echo "${variable} must be a nonzero contract address." >&2
        exit 1
    fi
done

cat > "${web_dir}/runtime-config.js" <<CONFIG
globalThis.EvanopolisConfig = {
  roomsApiUrl: "https://${ROOMS_DOMAIN}",
  authApiUrl: "https://${AUTH_DOMAIN}",
  gameServerUrl: "wss://${GAME_DOMAIN}/match",
  payment: {
    chainId: "${CHAIN_ID}",
    tokenAddress: "${PAYMENT_TOKEN_ADDRESS}",
    handlerAddress: "${PAYMENT_HANDLER_ADDRESS}",
    adapterAddress: "${PAYMENT_ADAPTER_ADDRESS}",
  },
};
CONFIG
