# Decisions

Architecture decision records. Newest last.

## ADR-001: Victoria stack behind an OpenTelemetry Collector, Grafana on top

**Context.** One app (homeroom.page) on one LXC, a Cloudflare tunnel in front, a home server with spare cores and RAM but one operator. We want traces, metrics, and logs correlated by trace id, and we want to learn observability on the real thing, not a toy.

**Decision.** OpenTelemetry Collector (contrib) receives OTLP from the app and scrapes Prometheus endpoints. It writes metrics to VictoriaMetrics by remote write, logs to VictoriaLogs by OTLP, traces to VictoriaTraces by OTLP. Grafana queries all three. Request rate, latency, and error metrics come from the collector's `spanmetrics` connector, derived from the app's traces, so the app emits no HTTP metrics of its own.

**Alternatives.**
- Grafana LGTM (Loki, Tempo, Mimir). More moving parts, more RAM, object storage expected for Tempo and Mimir at any scale. Overkill for one app.
- Prometheus + Loki + Jaeger. Three different query languages and storage models; Jaeger 2.x dropped the HTTP API Grafana's datasource expects (noted in the trace-backend debate).
- A hosted SaaS (Grafana Cloud free tier, Honeycomb free tier). Fastest, but the point is to run and understand the platform, and the free tiers cap retention.

**Consequences.** Three single-binary Go services with local disk, each under 200 MB RAM at this load. One query language per signal (PromQL, LogsQL, Jaeger UI semantics via Grafana). VictoriaMetrics stores no exemplars, so metric-to-trace jumps are done through logs (trace_id in every log line) rather than exemplars. VictoriaTraces is young (2025); if it misbehaves, Grafana Tempo is the drop-in swap behind the same collector pipeline. Grafana 12.1's Jaeger datasource backend ignores the URL path for trace searches, so a one-file nginx shim (`deploy/vt-jaeger`) maps `/api/*` to VictoriaTraces' `/select/jaeger/api/*`.

## ADR-002: Alerting in Grafana, delivered by ntfy

**Context.** Alerts must reach a phone. The spec draft said vmalert plus a notifier.

**Decision.** Grafana unified alerting evaluates rules (provisioned as code) and posts to a self-hosted ntfy server in the same compose stack; the ntfy app on the phone subscribes to the `homeroom` topic. UptimeRobot stays as the external dead-man's switch.

**Why not vmalert.** It needs an Alertmanager too, and that is a second rules language and a second UI for one operator. Grafana alerting is one place to see, silence, and edit, and the rules live next to the dashboards they belong to.

**Consequences.** If Grafana is down, internal alerts are down; UptimeRobot covers that case. ntfy is free, needs no account, and works on iOS and Android.

## ADR-003: App logs travel by OTLP, not by tailing container output

**Context.** The app runs in Docker on a different LXC from the collector.

**Decision.** The app's `log()` wrapper writes JSON to stdout (so `docker compose logs` still works) and emits the same record to the OpenTelemetry logs API, which the Node SDK batches to the collector with `trace_id` and `span_id` attached. The collector does not tail Docker logs.

**Why.** Tailing would need a collector or agent on the app LXC with the Docker socket mounted; OTLP needs nothing but an endpoint and keeps trace correlation exact.

**Consequences.** Logs from `cloudflared` and `node_exporter` are not shipped; their metrics are. If the collector is unreachable the app keeps running and drops telemetry after its export buffer fills.

## ADR-004: No browser telemetry, and seller analytics stay out of this stack

Storefront pages carry no OTel SDK: it would cost LCP budget and contradict the no-visitor-tracking promise in docs/ANALYTICS.md of the app repo. Seller analytics live in the app's SQLite. The one bridge is a low-cardinality counter (`homeroom.events_written{kind}`) bumped on the same write; nothing in this stack is ever labeled by storefront, handle, card, source, or country.
