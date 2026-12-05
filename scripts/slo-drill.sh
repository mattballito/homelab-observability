#!/usr/bin/env bash
# Fire drill for the storefront-availability burn-rate alerts (deploy/grafana/provisioning/alerting/slo-rules.yml).
#
# Writes ten minutes of fake storefront traffic at a 50% 5xx ratio into VictoriaMetrics, tagged drill="slo".
# The SLO queries sum over every matching series, so the drill series count; within about two minutes the
# fast and medium tiers page (normal priority) and the slow tier sends a ticket (low priority), unless real
# traffic is heavy enough to dilute 600 errors. After DRILL_HOLD seconds the drill series are deleted, which
# removes them from the error budget too, and the alerts resolve on the next evaluation.
# Do not run it twice within 5 minutes: a re-fire inside group_interval can be folded into one notification.
#
# Usage: scripts/slo-drill.sh                      # through ssh to the telemetry LXC
#        VM_URL=http://localhost:8428 scripts/slo-drill.sh   # against a reachable VictoriaMetrics
set -euo pipefail
HOST="${TELEMETRY_HOST:-ser8-telemetry}"
HOLD="${DRILL_HOLD:-300}"   # keep above group_wait + one evaluation; resolve notices follow within group_interval (5m)
SEL='{__name__="calls_total",drill="slo"}'

vm() { # vm <path> [curl args...]: run curl against VictoriaMetrics, locally or on the telemetry host
  local path="$1"; shift
  if [ -n "${VM_URL:-}" ]; then curl -fsS "$@" "$VM_URL$path"; else ssh "$HOST" curl -fsS "$(printf '%q ' "$@")" "http://localhost:8428$path"; fi
}

labels='service_name="homeroom",span_kind="SPAN_KIND_SERVER",http_route="/s/[handle]",drill="slo"'
now=$(date +%s)
data=$(for i in $(seq 0 40); do
  ts=$(( (now - 600 + i * 15) * 1000 )); n=$(( i * 15 ))   # 1 req/s per series, counters start at 0
  echo "calls_total{${labels},http_status_code=\"200\"} $n $ts"
  echo "calls_total{${labels},http_status_code=\"500\"} $n $ts"
done)

echo "==> writing drill series (600 ok, 600 5xx over the last 10 minutes)"
if [ -n "${VM_URL:-}" ]; then printf '%s\n' "$data" | curl -fsS --data-binary @- "$VM_URL/api/v1/import/prometheus"
else printf '%s\n' "$data" | ssh "$HOST" curl -fsS --data-binary @- http://localhost:8428/api/v1/import/prometheus; fi
cleanup() { echo "==> deleting drill series"; vm "/api/v1/admin/tsdb/delete_series" --data-urlencode "match[]=$SEL" -o /dev/null && echo "   deleted; alerts resolve on the next evaluation, and the resolved notice arrives within ~5 minutes (group_interval)"; }
trap cleanup EXIT
echo "==> holding ${HOLD}s; expect pages within ~2 minutes (Grafana evaluates every 1m, then group_wait 30s)"
sleep "$HOLD"
