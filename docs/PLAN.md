# Plan

| Phase | Delivers | Status |
| --- | --- | --- |
| 0. Platform as code | Compose stack (collector, VictoriaMetrics, VictoriaLogs, VictoriaTraces, Grafana, ntfy), provisioned datasources, three dashboards, alert rules and contact point, deploy script, LXC creation script | code done 2026-10-05; validated against a scratch Docker host; waiting on LXC 120 |
| 1. App instrumentation | homeroom `instrumentation.ts`: request spans, spans around SQLite reads/writes, storage put, Resend send, Cloudflare purge; product counters; JSON logs with trace ids over OTLP; node runtime metrics | code done 2026-10-05 in the homeroom repo; exports when `OTEL_EXPORTER_OTLP_ENDPOINT` is set |
| 2. Edge and host signals | cloudflared metrics endpoint and node_exporter on the app LXC scraped by the collector; backup script reports last success as a metric | compose changes done in homeroom; scrape targets configured |
| 3. First week live | Tune alert thresholds against real traffic from the townhall week; add the "launch day" dashboard as a Grafana playlist for a wall screen | after LXC exists |
| 4. SLOs | Define the storefront availability and latency SLOs with error budgets in Grafana (docs/SLOS.md) | after two weeks of data |
| 5. Nice-to-haves | Public status page from the same metrics; synthetic check from the collector's `httpcheck` receiver; log-based detection of abuse patterns | parking lot |
