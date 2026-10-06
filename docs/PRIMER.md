# Primer: what runs here and why

Read this first. There is no Prometheus server and no vmalert in this stack; Grafana calls VictoriaMetrics "prometheus" only because it speaks the same query language and API.

## The pieces

| Piece | Job | Stands in for | You touch it |
| --- | --- | --- | --- |
| OpenTelemetry Collector | Front door. Receives traces, metrics, logs from the app over OTLP; scrapes `cloudflared` and `node_exporter`; derives request rate/latency/error metrics from traces (`spanmetrics`); fans out to the stores | One agent per signal | Only to add a scrape target in `deploy/otel/config.yml` |
| VictoriaMetrics | Metrics store: numbers over time, queried with PromQL | Prometheus the database | Via Grafana (datasource type `prometheus`) |
| VictoriaLogs | Log store: JSON lines with `trace_id`, queried with LogsQL | Loki, Elasticsearch | Explore → VictoriaLogs |
| VictoriaTraces | Trace store: one request's span tree, Jaeger-compatible query API | Jaeger, Tempo | Explore → VictoriaTraces (through the `vt-jaeger` path shim) |
| Grafana | The glass pane: dashboards, Explore, alert rules; everything provisioned from `deploy/grafana/` | — | Everything you look at |
| ntfy | Pushes Grafana alerts to the phone app, LAN only for now | PagerDuty for one person | The phone app, topic `homeroom` |
| `node_exporter`, `cloudflared --metrics` | Expose host and tunnel numbers on the app LXC for the collector to scrape | — | Never |

## Three ideas that unlock the rest

1. **Producer → store → viewer.** The app produces, the Victoria stores keep, Grafana shows. The collector sits between producer and stores so the app only knows one endpoint and the stores can be swapped (ADR-001).
2. **Metrics aggregate, traces explain, logs narrate.** Dashboards and alerts run on metrics because they are cheap and summarised. When a metric says "slow", a trace shows which call was slow. Logs carry `trace_id`, so a log line and its request are one click apart.
3. **PromQL is arithmetic over labeled series.** `homeroom_claims_total` is a counter. `increase(x[1h])` is "per hour". `rate(x[5m])` is "per second, smoothed". `sum by (outcome) (x)` splits by a label. `histogram_quantile(0.95, sum by (le) (rate(x_bucket[5m])))` is a p95. Every panel in `scripts/dashboards.mjs` is one of these shapes.

## Where the names come from

- `calls_total`, `duration_milliseconds_*` come from the collector's spanmetrics connector, labeled by `http_route`, `http_status_code`, `span_name`, `span_kind`.
- `homeroom_*_total` are the app's own counters (`lib/telemetry.ts` in the app repo), labeled only by small enums (`outcome`, `kind`).
- `nodejs_*`, `v8js_*` are Node runtime metrics from the app process.
- `node_*` are host metrics from node_exporter on the app LXC; `system_*` with `host_name="telemetry"` are this LXC's own.
- `cloudflared_*` are tunnel metrics.

## Daily use

- One glance at **Homeroom · Service**, top row. Green: requests steady, p95 under a few hundred ms, 5xx at 0, tunnel at 4.
- **Homeroom · Product** during launches and the townhall: claims, subscribes, sign-in emails by outcome.
- **Explore** when a number moves: VictoriaTraces → Search → service `homeroom` → open a slow row → "Logs for this span".
- The phone is the alert UI. Alerting → Silences is the only alert page you will visit, during maintenance.

## Reading list, in order

1. Grafana Labs, "Fundamentals of observability" (about an hour): the three signals and why they are joined.
2. Prometheus docs, "Querying basics" page only: `rate`, `increase`, `sum by`, `histogram_quantile`.
3. VictoriaLogs docs, LogsQL first page: `field:value`, `_msg:"text"`, `| limit N`.
4. OpenTelemetry docs, "Concepts → Signals", to understand what `lib/telemetry.ts` emits.
5. This repo's `docs/DECISIONS.md` for why these pieces and not Prometheus, Loki, Tempo, or vmalert.
