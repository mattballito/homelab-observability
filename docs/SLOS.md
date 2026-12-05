# SLOs

Initial targets; revisit after two weeks of real traffic.

| SLI | How measured | Target | Alerting |
| --- | --- | --- | --- |
| Storefront availability | Origin requests to `/s/[handle]` (server spans) with status < 500, over total, 30 days (spanmetrics) plus UptimeRobot keyword checks | 99.5% | Burn rate: page fast + medium, ticket slow |
| Storefront origin latency | Share of `/s/[handle]` server requests at or under 500 ms, 7 days (the p95 < 500 ms target stated as a ratio, so it has an error budget) | 95% | Burn rate: ticket medium + slow (never pages: the edge cache makes visitor latency mostly Cloudflare's) |
| Sign-in delivery | `homeroom_magic_link_sends_total{outcome="ok"}` over `ok + send_failed + budget`, 7 days. `rate_limited` is abuse protection working, so it is neither good nor bad | 99% | Burn rate: page medium, ticket slow; `hr-magic-fail` still pages on any failure |
| Backup freshness | `homeroom_backup_last_success_seconds` age | under 26 h | Threshold (`hr-backup`): a once-a-day yes/no has no event ratio to burn |

Error budget for availability at 99.5% over 30 days is 0.5% of requests, about 3.6 hours of full outage. A home power blip costs minutes, so the budget is realistic.

## How the alerts work

Definitions live in `scripts/slos.mjs`; `node scripts/slo-rules.mjs` generates `deploy/grafana/provisioning/alerting/slo-rules.yml` (commit both). The Service dashboard's top row shows budget left and the 1 h burn rate per SLO.

**Burn rate** is the error ratio divided by the budget (1 − objective). Burn rate 1 spends exactly the whole budget over the SLO period; 14.4 spends a 30-day budget in about 2 days.

**Tiers** (Google SRE Workbook, "Alerting on SLOs", the multi-window, multi-burn-rate table):

| Tier | Long / short window | Burn rate | 30-day budget spent when it fires | Availability threshold (0.5% budget) |
| --- | --- | --- | --- | --- |
| fast | 1 h / 5 m | 14.4 | 2% | 7.2% errors |
| medium | 6 h / 30 m | 6 | 5% | 3% errors |
| slow | 3 d / 6 h | 1 | 10% | 0.5% errors |

**Why two windows.** The long window says the burn is real and sustained, not one bad minute. The short window (1/12 of the long one) says it is still happening, so the alert resolves within minutes of a fix instead of staying red until the bad hour scrolls out of the long window.

**Page vs ticket.** `severity=critical` goes to ntfy at normal priority (the phone buzzes). `severity=warning` goes to the same topic at low priority (no sound; read it today). Routing is in `contact-points.yml`. Fast and medium burns on availability page because the month's budget is gone in 2 to 5 days; a 1× burn over 3 days is a ticket because it only means "on pace to use the whole budget".

**Low-traffic guard.** Homeroom has very little traffic, so one 500 among twenty requests is a 5% error ratio. Each rule also requires a minimum number of bad events in the long window (5 for availability, 10 for latency, 3 for sign-in). The numbers are a judgment call, not measured; revisit them once there is real traffic.

**Windows over 7-day SLOs.** The tier burn rates are the 30-day table's. On a 7-day SLO the same burn rate spends a larger share of the budget per hour (6× over 6 h is about 21% of a week's budget), which is acceptable for two SLOs that mostly ticket.

**What these alerts cannot see.** The SLI is measured at the origin from spans. If the app or the tunnel is down, no requests reach the origin and nothing is counted, so the ratio is empty, not 100%. Those cases page through `hr-no-traffic`, `hr-tunnel`, and UptimeRobot. No data on a burn-rate rule is treated as OK for that reason.

**Fire drill.** `scripts/slo-drill.sh` writes ten minutes of fake 50%-error storefront traffic (label `drill="slo"`), waits five minutes, then deletes it. Expect the availability pages within about two minutes.

**Not done yet.** Recording rules (vmalert or Grafana-managed) would precompute the ratios and make the 30-day budget panel cheap; at this series count the raw queries are fast enough, and every alert query reads raw counters so no recording pipeline can silently break it.
