#!/usr/bin/env bash
# Starts the demo environment (render.demo.yaml): schema, seed, API and worker in one service.
set -euo pipefail
cd "$(dirname "$0")/.."

(cd packages/database && npx prisma db push --skip-generate && npx tsx prisma/seed.ts)

(cd apps/worker && exec node --import tsx dist/main.js) & worker=$!
(cd apps/api && exec node --import tsx dist/apps/api/src/main.js) & api=$!
stop() { kill $worker $api 2>/dev/null || true; wait || true; exit "$1"; }
trap 'stop 0' TERM INT

# Fills the demo label once; a failure here must not take the environment down
(cd apps/api && npx tsx scripts/demo.ts) || echo 'demo: os dados de demonstração não foram criados' >&2

# If either one stops, exit so the platform restarts both
wait -n $worker $api || true
stop 1
