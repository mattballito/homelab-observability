# SLOs

Initial targets; revisit after two weeks of real traffic.

| SLI | How measured | Target |
| --- | --- | --- |
| Storefront availability | Origin requests to `/s/[handle]` with status < 500, over total, 30 days (spanmetrics) plus UptimeRobot keyword checks | 99.5% |
| Storefront origin latency | p95 of `/s/[handle]` server duration, 7 days | under 500 ms (the edge cache makes visitor latency mostly Cloudflare's) |
| Sign-in delivery | `homeroom_magic_link_sends_total{outcome="ok"}` over all sends, 7 days | 99% |
| Backup freshness | `homeroom_backup_last_success_seconds` age | under 26 h |

Error budget for availability at 99.5% over 30 days is about 3.6 hours. A home power blip costs minutes, so the budget is realistic.
