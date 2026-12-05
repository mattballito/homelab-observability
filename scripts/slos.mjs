// SLO definitions shared by scripts/slo-rules.mjs (alert rules) and scripts/dashboards.mjs (budget panels).
// docs/SLOS.md explains each SLI in prose; keep the two in step.
//
// Every SLI here is a ratio of bad events to valid events over a window, so one burn-rate formula fits all:
//   burn rate = (bad / valid over the window) / (1 - objective)
// A burn rate of 1 spends exactly the whole budget over the SLO period; 14.4 spends it in period / 14.4.

const APP = 'service_name="homeroom"';
// Storefront origin requests: server spans only (Next.js also emits internal spans), route pattern only.
const STOREFRONT = `${APP}, span_kind="SPAN_KIND_SERVER", http_route=~"/s/.*"`;

// Multi-window, multi-burn-rate tiers from the Google SRE Workbook, "Alerting on SLOs" (table 5-8, 30-day period).
// An alert fires only when BOTH windows exceed the threshold: the long window proves the burn is sustained,
// the short window proves it is still happening, so the alert resolves minutes after the problem stops.
export const TIERS = {
  fast: { long: "1h", short: "5m", burn: 14.4 }, // 2% of a 30-day budget in 1 hour
  medium: { long: "6h", short: "30m", burn: 6 }, // 5% of a 30-day budget in 6 hours
  slow: { long: "3d", short: "6h", burn: 1 }, // 10% of a 30-day budget in 3 days
};

export const SLOS = [
  {
    id: "storefront-availability",
    name: "Storefront availability",
    objective: 0.995,
    period: "30d",
    sli: "share of storefront origin requests that did not return 5xx",
    bad: (w) => `sum(increase(calls_total{${STOREFRONT}, http_status_code=~"5.."}[${w}]))`,
    valid: (w) => `sum(increase(calls_total{${STOREFRONT}}[${w}]))`,
    // Low traffic guard: never page on fewer than this many failed requests in the long window,
    // otherwise one 500 out of a handful of requests reads as a 20% error ratio.
    minBad: 5,
    alerts: [
      { tier: "fast", severity: "critical" },
      { tier: "medium", severity: "critical" },
      { tier: "slow", severity: "warning" },
    ],
    runbook: "Service dashboard → Error budget and Responses by status class; Explore → VictoriaLogs: level:error, follow trace_id. Total outages (app or tunnel down) show up as hr-no-traffic / hr-tunnel instead: no requests reach the origin to count.",
  },
  {
    id: "storefront-latency",
    name: "Storefront origin latency",
    objective: 0.95,
    period: "7d",
    sli: "share of storefront origin requests served in 500 ms or less (the docs/SLOS.md p95 target, stated as a ratio)",
    // duration_milliseconds_bucket{le="500"} counts requests at or under 500 ms; the 500ms spanmetrics bucket makes this exact.
    bad: (w) => `(sum(increase(duration_milliseconds_count{${STOREFRONT}}[${w}])) - sum(increase(duration_milliseconds_bucket{${STOREFRONT}, le="500"}[${w}])))`,
    valid: (w) => `sum(increase(duration_milliseconds_count{${STOREFRONT}}[${w}]))`,
    minBad: 10,
    // Slowness at the origin is mostly hidden by the Cloudflare cache, so it never pages: tickets only.
    alerts: [
      { tier: "medium", severity: "warning" },
      { tier: "slow", severity: "warning" },
    ],
    runbook: "Service dashboard → Server duration by route and SQLite busy; host CPU on the Hosts dashboard; find a slow /s/[handle] trace in Explore → VictoriaTraces.",
  },
  {
    id: "signin-delivery",
    name: "Sign-in email delivery",
    objective: 0.99,
    period: "7d",
    sli: "share of sign-in email attempts that were sent (rate_limited is abuse protection working, so it is not counted)",
    bad: (w) => `sum(increase(homeroom_magic_link_sends_total{outcome=~"send_failed|budget"}[${w}]))`,
    valid: (w) => `sum(increase(homeroom_magic_link_sends_total{outcome=~"ok|send_failed|budget"}[${w}]))`,
    minBad: 3,
    // hr-magic-fail already pages on any send failure within 10 minutes, which is the right fast alert at a
    // few sends a day. The burn-rate rules catch the slower leak: intermittent failures and the daily budget.
    alerts: [
      { tier: "medium", severity: "critical" },
      { tier: "slow", severity: "warning" },
    ],
    runbook: "Product dashboard → Sign-in emails by outcome; Resend status and API key; docker compose logs app | grep magic. If the outcome is budget, raise MAGIC_DAILY_BUDGET.",
  },
  // Backup freshness (< 26 h) stays a plain threshold alert (hr-backup in rules.yml): it is a once-a-day yes/no,
  // not a stream of events, so there is no ratio to burn.
];

/** Seconds in a window string like 5m, 6h, 3d, 30d. */
export function seconds(w) {
  const n = Number(w.slice(0, -1));
  return n * { m: 60, h: 3600, d: 86400 }[w.slice(-1)];
}

/** Error ratio over a window. A window with no bad-event series counts as zero bad events. */
export function errorRatio(slo, w) {
  return `(${slo.bad(w)} or vector(0)) / ${slo.valid(w)}`;
}
