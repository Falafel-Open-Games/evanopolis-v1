#!/usr/bin/env bash

set -euo pipefail

workflow=".github/workflows/web-release.yml"
compose="deploy/aws/quickstart/compose.yaml"
quickstart="deploy/aws/quickstart/start.sh"

workflow_revision="$(sed -nE 's/^[[:space:]]*TABLETOP_AUTH_SOURCE_REVISION:[[:space:]]*([0-9a-f]{40})$/\1/p' "${workflow}")"
workflow_image="$(sed -nE 's/^[[:space:]]*TABLETOP_AUTH_IMAGE:[[:space:]]*(ghcr\.io\/falafel-open-games\/tabletop-auth:sha-[0-9a-f]{40})$/\1/p' "${workflow}")"
workflow_digest="$(sed -nE 's/^[[:space:]]*TABLETOP_AUTH_DIGEST:[[:space:]]*(sha256:[0-9a-f]{64})$/\1/p' "${workflow}")"
compose_image="$(sed -nE 's/^[[:space:]]*image:[[:space:]]*(ghcr\.io\/falafel-open-games\/tabletop-auth:sha-[0-9a-f]{40})$/\1/p' "${compose}")"
quickstart_image="$(sed -nE 's/^[[:space:]]*auth_image="(ghcr\.io\/falafel-open-games\/tabletop-auth:sha-[0-9a-f]{40})"$/\1/p' "${quickstart}")"

for value_name in workflow_revision workflow_image workflow_digest compose_image quickstart_image; do
    if [[ -z "${!value_name}" ]]; then
        echo "Could not read ${value_name} from the release configuration." >&2
        exit 1
    fi
done

expected_image="ghcr.io/falafel-open-games/tabletop-auth:sha-${workflow_revision}"
if [[ "${workflow_image}" != "${expected_image}" ]]; then
    echo "Web release auth image does not match its source revision." >&2
    exit 1
fi
if [[ "${compose_image}" != "${workflow_image}" ]]; then
    echo "AWS compose auth image differs from the web release pin." >&2
    exit 1
fi
if [[ "${quickstart_image}" != "${workflow_image}" ]]; then
    echo "AWS quickstart auth image differs from the web release pin." >&2
    exit 1
fi

echo "Release auth pins agree on ${workflow_revision} (${workflow_digest})."
