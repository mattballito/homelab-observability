// Generates deploy/grafana/dashboards/*.json. Edit this file, run `node scripts/dashboards.mjs`.
import { writeFileSync, mkdirSync } from "node:fs";
import { SLOS, errorRatio } from "./slos.mjs";

const VM = { type: "prometheus", uid: "vm" };
const VL = { type: "victoriametrics-logs-datasource", uid: "vl" };
let id = 1;

const grid = (w, h) => ({ w, h });
function panel(title, targets, opts = {}) {
  return {
    id: id++,
    title,
    type: opts.type ?? "timeseries",
    datasource: opts.datasource ?? VM,
    gridPos: { x: 0, y: 0, ...grid(opts.w ?? 12, opts.h ?? 8) },
    fieldConfig: { defaults: { unit: opts.unit ?? "short", ...(opts.defaults ?? {}) }, overrides: [] },
    options: opts.options ?? { legend: { displayMode: "list", placement: "bottom" }, tooltip: { mode: "multi" } },
    targets: targets.map((t, i) => (typeof t === "string" ? { refId: String.fromCharCode(65 + i), expr: t, datasource: opts.datasource ?? VM } : { refId: String.fromCharCode(65 + i), datasource: opts.datasource ?? VM, ...t })),
  };
}
function stat(title, expr, opts = {}) {
  return panel(title, [{ expr, instant: true }], { type: "stat", w: opts.w ?? 4, h: 4, unit: opts.unit ?? "short", options: { reduceOptions: { calcs: ["lastNotNull"] }, colorMode: "value", graphMode: "none" } });
}
function row(title) {
  return { id: id++, type: "row", title, collapsed: false, gridPos: { x: 0, y: 0, w: 24, h: 1 }, panels: [] };
}
/** Lay panels out left-to-right, wrapping at 24 columns. */
function layout(panels) {
  let x = 0, y = 0, rowH = 0;
  for (const p of panels) {
    if (p.type === "row") { if (x > 0) { y += rowH; x = 0; rowH = 0; } p.gridPos = { x: 0, y, w: 24, h: 1 }; y += 1; continue; }
    if (x + p.gridPos.w > 24) { y += rowH; x = 0; rowH = 0; }
    p.gridPos.x = x; p.gridPos.y = y; x += p.gridPos.w; rowH = Math.max(rowH, p.gridPos.h);
  }
  return panels;
}
function dashboard(uid, title, panels, refresh = "30s") {
  return { uid, title, tags: ["homeroom"], timezone: "browser", schemaVersion: 39, version: 1, refresh, time: { from: "now-6h", to: "now" }, editable: false, panels: layout(panels), templating: { list: [] } };
}

const APP = 'service_name="homeroom"';

// Error budget per SLO: how much of the period's budget is left, and how fast it is burning right now.
const budgetPanels = SLOS.flatMap((slo) => {
  const budget = +(1 - slo.objective).toFixed(6);
  return [
    stat(`${slo.name}: budget left (${slo.period})`, `1 - (${errorRatio(slo, slo.period)}) / ${budget}`, { unit: "percentunit", w: 5 }),
    stat(`${slo.name}: burn rate (1h)`, `(${errorRatio(slo, "1h")}) / ${budget}`, { unit: "x", w: 3 }),
  ];
});

const service = dashboard("homeroom-service", "Homeroom · Service", [
  row("Error budget (SLOs, docs/SLOS.md)"),
  ...budgetPanels,
  row("Right now"),
  stat("Origin req/s", `sum(rate(calls_total{${APP}, span_kind="SPAN_KIND_SERVER"}[5m]))`, { unit: "reqps" }),
  stat("p95 storefront", `histogram_quantile(0.95, sum by (le) (rate(duration_milliseconds_bucket{${APP}, http_route=~"/s/.*"}[5m])))`, { unit: "ms" }),
  stat("5xx %", `100 * sum(rate(calls_total{${APP}, http_status_code=~"5.."}[5m])) / clamp_min(sum(rate(calls_total{${APP}}[5m])), 0.001)`, { unit: "percent" }),
  stat("Tunnel connections", `sum(cloudflared_tunnel_ha_connections{job="cloudflared"})`),
  stat("SQLite busy (1h)", `sum(increase(homeroom_sqlite_busy_total[1h]))`),
  stat("Event loop lag p99", `nodejs_eventloop_delay_p99_seconds{${APP}} * 1000`, { unit: "ms" }),
  row("Traffic"),
  panel("Origin requests by route class", [
    { expr: `sum(rate(calls_total{${APP}, http_route=~"/s/.*"}[5m]))`, legendFormat: "storefront (cache miss)" },
    { expr: `sum(rate(calls_total{${APP}, http_route=~"/api/.*"}[5m]))`, legendFormat: "api" },
    { expr: `sum(rate(calls_total{${APP}, http_route=~"/s/.*/go/.*"}[5m]))`, legendFormat: "go redirects" },
    { expr: `sum(rate(calls_total{${APP}, http_route!~"/s/.*|/api/.*"}[5m]))`, legendFormat: "apex" },
  ], { unit: "reqps" }),
  panel("Edge vs origin (cloudflared total requests)", [{ expr: `sum(rate(cloudflared_tunnel_total_requests{job="cloudflared"}[5m]))`, legendFormat: "through tunnel" }], { unit: "reqps" }),
  row("Latency and errors"),
  panel("Server duration by route (p50 / p95)", [
    { expr: `histogram_quantile(0.50, sum by (le, http_route) (rate(duration_milliseconds_bucket{${APP}}[5m])))`, legendFormat: "p50 {{http_route}}" },
    { expr: `histogram_quantile(0.95, sum by (le, http_route) (rate(duration_milliseconds_bucket{${APP}}[5m])))`, legendFormat: "p95 {{http_route}}" },
  ], { unit: "ms" }),
  panel("Responses by status class", [{ expr: `sum by (http_status_code) (rate(calls_total{${APP}}[5m]))`, legendFormat: "{{http_status_code}}" }], { unit: "reqps" }),
  row("Inside the app"),
  panel("Internal spans p95 (sqlite, storage, email, purge)", [{ expr: `histogram_quantile(0.95, sum by (le, span_name) (rate(duration_milliseconds_bucket{${APP}, span_name=~"sqlite\\\\..*|storage\\\\..*|email\\\\..*|cloudflare\\\\..*"}[5m])))`, legendFormat: "{{span_name}}" }], { unit: "ms" }),
  panel("Node: heap used and event loop lag", [
    { expr: `sum(v8js_memory_heap_used_bytes{${APP}})`, legendFormat: "heap used" },
    { expr: `nodejs_eventloop_delay_p99_seconds{${APP}} * 1000`, legendFormat: "loop lag p99 ms" },
  ]),
  row("Recent errors"),
  panel("Error logs", [{ expr: `{service.name="homeroom"} level:error`, queryType: "instant" }], { type: "logs", datasource: VL, w: 24, h: 10, options: { showTime: true, wrapLogMessage: true, sortOrder: "Descending" } }),
]);

const product = dashboard("homeroom-product", "Homeroom · Product", [
  row("Today"),
  stat("Claims (24h)", `sum(increase(homeroom_claims_total[24h]))`),
  stat("Subscribes (24h)", `sum(increase(homeroom_subscribes_total[24h]))`),
  stat("Sign-in emails (24h)", `sum(increase(homeroom_magic_link_sends_total{outcome="ok"}[24h]))`),
  stat("Go redirects (24h)", `sum(increase(homeroom_go_redirects_total[24h]))`),
  stat("Views written (24h)", `sum(increase(homeroom_events_written_total{kind="view"}[24h]))`),
  stat("Uploads (24h)", `sum(increase(homeroom_uploads_total[24h]))`),
  row("Over time"),
  panel("Claims and subscribes per hour", [
    { expr: `sum(increase(homeroom_claims_total[1h]))`, legendFormat: "claims" },
    { expr: `sum(increase(homeroom_subscribes_total[1h]))`, legendFormat: "subscribes" },
  ], { type: "timeseries", defaults: { custom: { drawStyle: "bars", fillOpacity: 60 } } }),
  panel("Sign-in emails by outcome per hour", [{ expr: `sum by (outcome) (increase(homeroom_magic_link_sends_total[1h]))`, legendFormat: "{{outcome}}" }], { defaults: { custom: { drawStyle: "bars", fillOpacity: 60, stacking: { mode: "normal" } } } }),
  panel("Visitor events written per hour", [{ expr: `sum by (kind) (increase(homeroom_events_written_total[1h]))`, legendFormat: "{{kind}}" }]),
  panel("Go redirects and uploads per hour", [
    { expr: `sum(increase(homeroom_go_redirects_total[1h]))`, legendFormat: "go redirects" },
    { expr: `sum(increase(homeroom_uploads_total[1h]))`, legendFormat: "uploads" },
  ]),
  row("Operations"),
  stat("Backup age", `time() - max(homeroom_backup_last_success_seconds)`, { unit: "s" }),
  stat("Purges (24h)", `sum(increase(homeroom_cloudflare_purges_total{outcome="ok"}[24h]))`),
  stat("Purge failures (24h)", `sum(increase(homeroom_cloudflare_purges_total{outcome!="ok"}[24h]))`),
]);

const hosts = dashboard("homeroom-hosts", "Homeroom · Hosts", [
  row("App LXC (node_exporter)"),
  panel("CPU %", [{ expr: `100 - avg(rate(node_cpu_seconds_total{job="node", mode="idle"}[5m])) * 100`, legendFormat: "cpu" }], { unit: "percent", defaults: { min: 0, max: 100 } }),
  panel("Memory", [
    { expr: `node_memory_MemTotal_bytes{job="node"} - node_memory_MemAvailable_bytes{job="node"}`, legendFormat: "used" },
    { expr: `node_memory_MemTotal_bytes{job="node"}`, legendFormat: "total" },
  ], { unit: "bytes" }),
  panel("Root disk used %", [{ expr: `100 * (1 - node_filesystem_avail_bytes{job="node", mountpoint="/"} / node_filesystem_size_bytes{job="node", mountpoint="/"})`, legendFormat: "/" }], { unit: "percent", defaults: { min: 0, max: 100 } }),
  panel("Network (eth0)", [
    { expr: `rate(node_network_receive_bytes_total{job="node", device="eth0"}[5m])`, legendFormat: "in" },
    { expr: `rate(node_network_transmit_bytes_total{job="node", device="eth0"}[5m])`, legendFormat: "out" },
  ], { unit: "Bps" }),
  row("Telemetry LXC (hostmetrics)"),
  panel("CPU %", [{ expr: `100 * (1 - avg(rate(system_cpu_time_seconds_total{host_name="telemetry", state="idle"}[5m])))`, legendFormat: "cpu" }], { unit: "percent", defaults: { min: 0, max: 100 } }),
  panel("Memory used", [{ expr: `system_memory_usage_bytes{host_name="telemetry", state="used"}`, legendFormat: "used" }], { unit: "bytes" }),
  panel("Disk used %", [{ expr: `100 * system_filesystem_usage_bytes{host_name="telemetry", state="used", mountpoint="/hostfs"} / sum without (state) (system_filesystem_usage_bytes{host_name="telemetry", mountpoint="/hostfs"})`, legendFormat: "/" }], { unit: "percent" }),
  row("Cloudflare tunnel"),
  panel("Tunnel requests and connections", [
    { expr: `sum(rate(cloudflared_tunnel_total_requests{job="cloudflared"}[5m]))`, legendFormat: "req/s" },
    { expr: `sum(cloudflared_tunnel_ha_connections{job="cloudflared"})`, legendFormat: "connections" },
  ]),
  panel("Tunnel request errors", [{ expr: `sum(rate(cloudflared_tunnel_request_errors{job="cloudflared"}[5m]))`, legendFormat: "errors/s" }]),
]);

mkdirSync("deploy/grafana/dashboards", { recursive: true });
for (const d of [service, product, hosts]) {
  writeFileSync(`deploy/grafana/dashboards/${d.uid}.json`, JSON.stringify(d, null, 2) + "\n");
  console.log("wrote", d.uid, d.panels.length, "panels");
}
