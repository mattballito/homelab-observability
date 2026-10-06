# homelab-observability

The glass pane for homeroom.page and the SER8: one Grafana, fed by an OpenTelemetry Collector, backed by VictoriaMetrics (metrics), VictoriaLogs (logs), and VictoriaTraces (traces), with alerts pushed to a phone through ntfy. Everything is code in `deploy/` and ships to a dedicated Proxmox LXC with `deploy/deploy.sh`.

```
homeroom app (LXC 110) ──OTLP──▶ otel-collector ──▶ VictoriaMetrics ──┐
cloudflared metrics ─────scrape─▶       │       ──▶ VictoriaLogs    ──┼──▶ Grafana ──▶ ntfy ──▶ phone
node_exporter ───────────scrape─▶       │       ──▶ VictoriaTraces  ──┘
                                        └── spanmetrics: request rate / latency / errors derived from traces
```

- `docs/DECISIONS.md`: why these pieces and not others.
- `docs/PLAN.md`: phases, what each delivers, what is done.
- `docs/CONVENTIONS.md`, `docs/CARDINALITY.md`, `docs/SLOS.md`: the rules the dashboards and alerts follow.
- `deploy/`: compose stack, collector config, Grafana provisioning (datasources, dashboards, alert rules, contact point), ntfy config.
- `scripts/create-lxc.sh`: the Proxmox command that makes the telemetry container.

## Quick start

1. On the Proxmox host, run `scripts/create-lxc.sh` (creates LXC 120 `telemetry` with nesting, installs Docker and rsync). Add an SSH alias `ser8-telemetry` for it. `deploy/deploy.sh` runs from your machine, not on the LXC: it needs this repo checked out locally and rsyncs it over.
2. Copy `deploy/.env.example` to `/opt/observability/deploy/.env` on the LXC and fill in the three values.
3. `deploy/deploy.sh` from this repo. Grafana is at `http://<telemetry-ip>:3000`, ntfy at `http://<telemetry-ip>:8090`.
4. On the app side, set `OTEL_EXPORTER_OTLP_ENDPOINT=http://<telemetry-ip>:4318` in homeroom's `.env` and restart. Traces, metrics, and logs start flowing; the dashboards fill within a minute.
5. Install the ntfy app on your phone and subscribe to `http://<telemetry-ip>:8090/homeroom`.
