#!/usr/bin/env bash
# Stop the internal test environment. --wipe also deletes the database, files and sign-in data.
set -euo pipefail
cd "$(dirname "$0")/../.."
args=(down)
[[ "${1:-}" == "--wipe" ]] && args+=(-v)
docker compose --env-file infra/test-env/.env -f infra/docker/docker-compose.yml -f infra/docker/docker-compose.test-env.yml "${args[@]}"
