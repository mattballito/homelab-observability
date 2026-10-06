# Plan

| Phase | Delivers | Status |
| --- | --- | --- |
| 0. Platform as code | Compose stack (collector, VictoriaMetrics, VictoriaLogs, VictoriaTraces, Grafana, ntfy), provisioned datasources, three dashboards, alert rules and contact point, deploy script, LXC creation script | validated 2026-10-06 on a scratch Docker host with the real app exporting: spanmetrics, app counters, runtime gauges in VictoriaMetrics; logs with trace ids in VictoriaLogs; nested request spans in VictoriaTraces. Waiting on LXC 120 |
| 1. App instrumentation | homeroom `instrumentation.ts`: request spans, spans around SQLite reads/writes, storage put, Resend send, Cloudflare purge; product counters; JSON logs with trace ids over OTLP; node runtime metrics | done and verified end to end 2026-10-06; exports only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set |
| 2. Edge and host signals | cloudflared metrics endpoint and node_exporter on the app LXC scraped by the collector; backup script reports last success as a metric | compose changes done in homeroom; scrape targets configured |
| 3. First week live | Tune alert thresholds against real traffic from the townhall week; add the "launch day" dashboard as a Grafana playlist for a wall screen | after LXC exists |
| 4. SLOs | Define the storefront availability and latency SLOs with error budgets in Grafana (docs/SLOS.md) | after two weeks of data |
| 5. Nice-to-haves | Public status page from the same metrics; synthetic check from the collector's `httpcheck` receiver; log-based detection of abuse patterns | parking lot |
