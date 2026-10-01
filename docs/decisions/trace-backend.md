# ADR: Trace backend for the homelab observability platform

- **Status:** Accepted, 2026-09-30
- **Decision:** Run **VictoriaTraces** (single-node) as the trace backend. Fallback is **Jaeger v2 + Badger, pinned ≤ 2.20.x**. **Grafana Tempo is rejected** for this host.
- **Deciders:** Proposer, Critic, Decider (Agent Office debate, 3 rounds; notes in `.meeting/`)

## Context

- One Proxmox host, ~27 GB RAM shared with other services. Everything runs as native binaries under systemd in Debian 13 LXC containers. No Docker.
- Metrics already go to VictoriaMetrics, logs to VictoriaLogs. An OpenTelemetry Collector is (or will be) the single ingest point.
- Requirements from the brief: low operational burden, low memory, OTLP ingest, Grafana trace-to-logs and "exemplar correlation".
- Traces are the least critical of the three signals here. Losing a week of traces is acceptable; losing metrics or logs is not.

## Options considered

| | VictoriaTraces | Jaeger v2 | Grafana Tempo |
|---|---|---|---|
| **Version / maturity** | v0.12.0 (2026-09-29). Still 0.x. README: "work in progress… on-disk data structures and API endpoints may change and may not be backward compatible." v0.12.0 already shipped a breaking change (`/internal/*` POST-only). ~480 GitHub stars. | v2.21.0 (2026-09-14). CNCF graduated, 10+ years. v2 is an OpenTelemetry Collector distribution. v1 EOL 2025-12-31. | v3.0. Mature project, but 3.0 is a fresh architecture (live-store, Kafka in microservices mode, scalable-monolithic removed). |
| **Memory on one node** | Vendor benchmark at 10k spans/s: 1.15 GiB RSS vs Tempo 4.26 GiB (vendor-published, discount it). Homelab idle expected in the low hundreds of MB. Caches default to 60% of system RAM unless `-memory.allowedBytes` is set. | No official sizing. Collector baseline is modest; Badger memtables grow with volume. Estimate 200–500 MB. | **Grafana's own docs: start at 4 CPU / 4–8 GB; 16 GB+ if co-located with Grafana or metrics, or with metrics-generator on.** Docs warn of OOM from live-store + querier in one process. |
| **Ops shape** | Same binary/flag/retention/systemd conventions as VictoriaMetrics and VictoriaLogs. Time- and size-based retention. Built-in trace UI since v0.12.0. | Single binary, but a second config dialect (OTel Collector YAML). Badger: "only suitable for a single-node deployment"; cannot be shared between collector and query roles. | Monolithic mode runs without Kafka on local FS, described as for "local installation, testing, or small-scale deployments." WAL + blocks + compactor tuning. A second vendor's upgrade cadence in an all-Victoria stack. |
| **OTLP ingest** | OTLP/HTTP at `/insert/opentelemetry/v1/traces` on `:10428` (on by default). OTLP/gRPC via `-otlpGRPCListenAddr=:4317` (**off unless set**). | Native OTLP 4317/4318. | Native OTLP 4317/4318. |
| **Grafana datasource** | No native plugin. Speaks the Jaeger v1 JSON API at `/select/jaeger` (stable) and a Tempo/TraceQL API at `/select/tempo` (experimental, v0.8.0+; Traces Drilldown via v0.9.x). | Built-in Jaeger datasource. **But v2.21.0 removed `GET /api/services`, `/api/operations`, `/api/services/{svc}/operations` and `GET /api/traces` (search)** (PR #9260). Grafana's Jaeger datasource still uses those REST paths; its gRPC flag is experimental and does not cover search. Plain Jaeger 2.21 + Grafana = broken service dropdown and search. | Built-in Tempo datasource, first-class TraceQL and Drilldown. |
| **Trace → VictoriaLogs** | Works via the Jaeger datasource and the Tempo datasource. Grafana PR #105985 (merged 2025-07-11) added VictoriaLogs to the shared span-link code; VictoriaLogs docs: "Tempo, Jaeger, and Zipkin data sources support Trace to logs… Supported since Grafana v12.2.0." | Same (Jaeger datasource), on versions where the datasource still works. | Same (Tempo datasource). |
| **Exemplars** | **Not possible on this stack with any backend.** VictoriaMetrics reverted exemplar support on 2024-07-03 and its Grafana datasource docs state: "VictoriaMetrics storage doesn't support exemplars for traversing from time series to specific trace." | Same. | Same. |

## Decision

**VictoriaTraces, single-node, native binary under systemd in its own Debian 13 LXC.**

Why it wins:

- **Memory is the binding constraint, and Tempo fails it.** Grafana's own sizing (4–8 GB base, 16 GB co-located) would make the least important signal the largest consumer on a 27 GB shared host. VictoriaTraces and Jaeger both fit in about 1 GB; VictoriaTraces is expected to be the smaller of the two.
- **Operational fit.** Same shape as the two Victoria components already in production: one static binary, flags not YAML, `-retentionPeriod` plus a disk cap, same systemd unit template, same upgrade habits, one vendor's changelog to follow. Jaeger would add an OTel-Collector YAML dialect and a Badger lifecycle; Tempo adds WAL/blocks/compactor tuning and a second vendor.
- **Grafana works with built-in datasources today**, and VictoriaTraces is currently *better* positioned than Jaeger 2.21 because it still serves the Jaeger v1 JSON API that Grafana's Jaeger datasource depends on.
- **The risk we accept is maturity**, and it is bounded: 14-day retention, no backups, pinned version, changelog read before every bump. A breaking upgrade costs at most two weeks of homelab traces.

## Wiring

**Preconditions**

- Grafana ≥ 12.2.0 (trace-to-logs into VictoriaLogs from Jaeger/Tempo datasources).
- `otelcol-contrib` running in its own LXC as the single ingest point. Budget it: ~150–300 MB RSS. It is part of the trace pipeline's cost whichever backend is chosen.

**VictoriaTraces service** (LXC `traces`, 1 GiB RAM, 1 vCPU to start)

```
victoria-traces \
  -storageDataPath=/var/lib/victoriatraces \
  -retentionPeriod=14d \
  -retention.maxDiskSpaceUsageBytes=20GiB \
  -memory.allowedBytes=512MiB \
  -httpListenAddr=:10428 \
  -otlpGRPCListenAddr=:4317
```

- `-memory.allowedBytes` must be set explicitly; the default is 60% of system memory, which in a 1 GiB LXC looks like a leak. 512 MiB is the compromise between the Critic's 256 MiB and the Decider's 768 MiB; revisit after two weeks of measurement.
- Pin the version in the unit file. Read the changelog before every bump.
- Scrape `/metrics` into VictoriaMetrics. Alert on `process_resident_memory_bytes` > 768 MiB sustained and on disk usage.

**OTel Collector**

- Receives OTLP from apps; exports traces OTLP/gRPC to `traces:4317`.
- Runs `spanmetrics` (and optionally `servicegraph`) connectors → VictoriaMetrics, with the same `service.name` / `job` / `instance` labels used for logs and metrics. This is the exemplar substitute.
- Enforces log field names for trace context: top-level `trace_id` and `span_id` on every log line that can carry them (transform/attributes processor), so Grafana's generated VictoriaLogs query `trace_id:="${__trace.traceId}" AND span_id:="${__span.spanId}"` matches. Enforce once in the collector, not per app. Record this in `docs/CONVENTIONS.md`.

**Grafana datasources** (provision both trace datasources against the same backend)

1. `VictoriaTraces (Jaeger API)` → `http://traces:10428/select/jaeger`. **Default.** Trace-to-logs → VictoriaLogs datasource keyed on `trace_id`/`span_id`. Trace-to-metrics → spanmetrics RED queries. Node graph on.
2. `VictoriaTraces (Tempo API)` → `http://traces:10428/select/tempo`. For TraceQL and Traces Drilldown. Same trace-to-logs config. Labelled experimental; nothing provisioned depends on it. It exists because Grafana is moving its Jaeger datasource toward api_v3/gRPC, and the Tempo path is the one Grafana is investing in.
3. VictoriaLogs datasource: OpenTelemetry preset, `trace_id` derived field → the Jaeger-API datasource (logs → traces; the preset currently supports only Jaeger as target).
4. VictoriaMetrics datasource: metrics → traces and metrics → logs via Grafana Correlations on shared labels. Trace-to-metrics *into* the VictoriaMetrics datasource is pending Grafana 12.4.0; until then point trace-to-metrics at a Prometheus-type datasource aimed at VictoriaMetrics' Prometheus-compatible API if needed.

## Deviation from the brief: exemplars

The brief asked for "exemplar correlation". **It cannot be delivered on this stack by any trace backend**, because VictoriaMetrics does not store exemplars (support added once, reverted 2024-07-03; maintainers recommend label/time correlation instead). The requirement is reworded to:

> Metrics ↔ traces ↔ logs correlation via shared `service.name`/`job`/`instance` labels, `trace_id`/`span_id` in log lines (links both directions), and spanmetrics-derived RED metrics with trace-to-metrics links. Prometheus-style exemplars are out of scope.

## Options that lost

- **Grafana Tempo.** Best Grafana integration (native TraceQL, Drilldown, metrics-generator) and the most mature on the Grafana side. Rejected because its documented memory floor (4–8 GB, 16 GB co-located) is incompatible with a shared 27 GB host; 3.0 is a new architecture whose design center is Kafka plus object storage; and it would be the only non-Victoria storage component. Its one real advantage, TraceQL/Drilldown, is partly available through VictoriaTraces' Tempo API. **Not held in reserve as a fallback**: a fallback that fails the binding constraint is not a fallback.
- **Jaeger v2 + Badger.** The mature, low-memory, boring option. Loses on operational fit (second config dialect, Badger lifecycle), and as of 2.21.0 on Grafana compatibility (v1 REST endpoints removed; Grafana's datasource not yet on api_v3). Badger is documented as single-node only, which is fine here. **Kept as the fallback**, pinned ≤ 2.20.x until Grafana completes its api_v3 migration.

## Fallback plan

- Jaeger v2 (≤ 2.20.x) + Badger, config kept in this repo under `config/jaeger/` (to be written).
- Swap = new systemd unit, repoint the OTel Collector exporter, change the Jaeger-API datasource URL. Trace-to-logs config is unchanged. Retention of 14 days means history loss is tolerable.
- Pre-flight once before trusting it: confirm Grafana's Jaeger datasource search and service dropdown work against the pinned Jaeger version.

## Switch triggers (review at 30 and 90 days)

Switch to the fallback if any of:

1. VictoriaTraces RSS sustained > 1 GiB at homelab volume with `-memory.allowedBytes=512MiB` set (alert at 768 MiB).
2. More than one upgrade in 90 days requires a data wipe.
3. A Grafana release breaks the `/select/jaeger` compatibility layer *and* the `/select/tempo` path proves unusable *and* VictoriaMetrics does not fix it within one release cycle.
4. The trace-to-logs button fails to resolve into VictoriaLogs on both datasources after the field-name convention is enforced.

## Still open

- **Real memory numbers.** Record idle and loaded RSS after two weeks and replace the vendor's 3.7x claim with measured figures in the blog post. Re-tune `-memory.allowedBytes` then.
- **Grafana's Jaeger datasource roadmap.** When Grafana moves fully to Jaeger api_v3/gRPC, `/select/jaeger` goes stale unless VictoriaTraces adds api_v3. Watch both changelogs; the Tempo-API datasource is the hedge.
- **Trace-to-metrics into the VictoriaMetrics datasource** waits on Grafana 12.4.0.
- **Service graph.** Not provided by VictoriaTraces. Decide whether the `servicegraph` connector's extra CPU is worth it for a homelab; default off.
- **Log field convention** (`trace_id`/`span_id`) must land in `docs/CONVENTIONS.md` before trace-to-logs is declared working.
- **Auth.** None of the three authenticate on their own; the trace endpoints sit LAN-only or behind vmauth/reverse proxy, same as VictoriaMetrics and VictoriaLogs.

## Recommendation

Run VictoriaTraces single-node in a 1 GiB LXC with an explicit memory cap and 14-day retention, ingest through the OTel Collector over OTLP/gRPC, and wire Grafana ≥ 12.2 with a Jaeger-API datasource as default plus a Tempo-API datasource for TraceQL. Reword the exemplar requirement to label- and trace_id-based correlation. Keep a Jaeger v2 (≤ 2.20.x) + Badger config in the repo as the fallback and review the switch triggers at 30 and 90 days.

## For the blog

I went with VictoriaTraces because the rest of the stack is already VictoriaMetrics and VictoriaLogs: same single binary, same flags, same backup habits, and a fraction of Tempo's memory on a box where RAM is shared with everything else. It's still 0.x, so traces are disposable with two-week retention and a Jaeger v2 config sits in the drawer; Grafana talks to it through the Jaeger API, so the fallback is a URL change. Two surprises worth knowing before you copy this: VictoriaMetrics doesn't store exemplars, so metrics-to-traces is done with span metrics and shared labels rather than exemplar dots; and Jaeger 2.21 just removed the REST endpoints Grafana's Jaeger datasource uses, so if you go the Jaeger route, pin 2.20 for now.

## Sources

- VictoriaTraces docs (OTLP, flags, retention, memory flags): https://docs.victoriametrics.com/victoriatraces/
- VictoriaTraces changelog (v0.12.0 2026-09-29, VTUI, breaking POST-only change; Tempo API v0.8.0): https://docs.victoriametrics.com/victoriatraces/changelog/
- VictoriaTraces README "work in progress" warning: https://github.com/VictoriaMetrics/VictoriaTraces
- VictoriaTraces in Grafana (Jaeger and Tempo datasource paths): https://docs.victoriametrics.com/victoriatraces/querying/grafana
- VictoriaTraces OTLP ingestion (`-otlpGRPCListenAddr` opt-in, HTTP path): https://docs.victoriametrics.com/victoriatraces/data-ingestion/opentelemetry/
- Vendor benchmark vs Tempo (2025-06-09): https://victoriametrics.com/blog/dev-note-distributed-tracing-with-victorialogs/
- VictoriaLogs Grafana integration ("Tempo, Jaeger, and Zipkin… since Grafana v12.2.0"; OTel preset): https://docs.victoriametrics.com/victorialogs/integrations/grafana/
- VictoriaMetrics Grafana datasource ("storage doesn't support exemplars"; trace-to-metrics pending 12.4.0; Correlations): https://docs.victoriametrics.com/victoriametrics/integrations/grafana/datasource/
- VictoriaMetrics exemplar revert, 2024-07-03: https://forge.k3s.fr/github-mirrors/VictoriaMetrics/commit/cd152693c68eea0b1daeb2e492a7208c0cbd0ab1
- Grafana PR #105985, VictoriaLogs as trace-to-logs target in shared span-link code: https://github.com/grafana/grafana/pull/105985
- Grafana Jaeger datasource docs (trace-to-logs, trace-to-metrics, node graph): https://grafana.com/docs/grafana/latest/datasources/jaeger/
- Grafana Jaeger datasource troubleshooting (gRPC flag experimental; search still REST): https://grafana.com/docs/grafana/next/datasources/jaeger/troubleshooting/
- Tempo Linux single-binary install (4–8 GB / 16 GB sizing, 14d default retention): https://grafana.com/docs/tempo/latest/setup/linux/
- Tempo deployment modes (monolithic without Kafka, live-store, OOM note): https://grafana.com/docs/tempo/latest/reference-tempo-architecture/deployment-modes/
- Tempo 3.0 release notes: https://grafana.com/docs/tempo/latest/release-notes/v3-0/
- Jaeger releases (v2.21.0 2026-09-14, v2.20.0 2026-07-20): https://github.com/jaegertracing/jaeger/releases
- Jaeger v2.21.0 notes ("remove v1 http endpoints the ui no longer calls"; ClickHouse stable): https://github.com/jaegertracing/jaeger/releases/tag/v2.21.0
- Jaeger PR #9260 (exact endpoints removed/kept): https://github.com/jaegertracing/jaeger/pull/9260
- Jaeger v2 deployment (single binary, backends): https://www.jaegertracing.io/docs/latest/deployment/
- Jaeger Badger storage (single-node only): https://www.jaegertracing.io/docs/latest/storage/badger/
- Jaeger v2 release announcement (OTel Collector core): https://www.cncf.io/blog/2024/11/12/jaeger-v2-released-opentelemetry-in-the-core/
