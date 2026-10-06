#!/usr/bin/env bash
# Deploy the telemetry stack to the ser8-telemetry LXC: ship the committed
# deploy/ tree (never .env), regenerate dashboards first, then compose up.
set -euo pipefail
HOST="${TELEMETRY_HOST:-ser8-telemetry}"
DEST="${TELEMETRY_DEST:-/opt/observability}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

(cd "$ROOT" && node scripts/dashboards.mjs >/dev/null)
STAGE="$(mktemp -d)"; trap 'rm -rf "$STAGE"' EXIT
git -C "$ROOT" archive --format=tar HEAD deploy scripts | tar -x -C "$STAGE"
# Dashboards are generated, not committed; copy the fresh ones into the staged tree.
mkdir -p "$STAGE/deploy/grafana/dashboards"
cp "$ROOT"/deploy/grafana/dashboards/*.json "$STAGE/deploy/grafana/dashboards/"

echo "==> rsync to $HOST:$DEST"
rsync -az --delete --exclude '.env' "$STAGE/" "$HOST:$DEST/"
echo "==> compose up"
ssh "$HOST" "cd $DEST/deploy && docker compose pull -q && docker compose up -d --remove-orphans && docker compose ps"
