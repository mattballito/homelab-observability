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
echo "==> VictoriaLogs datasource plugin (downloaded on the LXC host; containers may lack egress)"
ssh "$HOST" "set -e; cd $DEST/deploy; mkdir -p grafana/plugins; if [ ! -f grafana/plugins/victoriametrics-logs-datasource/plugin.json ]; then \
  url=\$(curl -s https://api.github.com/repos/VictoriaMetrics/victorialogs-datasource/releases/latest | grep browser_download_url | grep -E 'victoriametrics-logs-datasource-v[0-9.]+\.zip\"' | head -1 | cut -d'\"' -f4); \
  echo \"   \$url\"; curl -sL \"\$url\" -o /tmp/vl-plugin.zip && rm -rf grafana/plugins/victoriametrics-logs-datasource && (command -v unzip >/dev/null || apt-get install -y -qq unzip >/dev/null) && unzip -q /tmp/vl-plugin.zip -d grafana/plugins/ && rm /tmp/vl-plugin.zip; fi; \
  ls grafana/plugins/; chown -R 472:472 grafana/plugins"

echo "==> compose up"
ssh "$HOST" "cd $DEST/deploy && docker compose pull -q && docker compose up -d --remove-orphans && docker compose ps"
# Grafana reads provisioning only at start; reload dashboards and alert rules so edits land without a restart.
ssh "$HOST" "cd $DEST/deploy && PW=\$(grep -E '^GRAFANA_ADMIN_PASSWORD=' .env | cut -d= -f2-) && for what in dashboards alerting datasources; do curl -s -u admin:\$PW -X POST http://localhost:3000/api/admin/provisioning/\$what/reload; echo; done"
