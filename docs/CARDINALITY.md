# Cardinality

Series count is what makes a metrics store slow or large, and it multiplies across labels. Budget for this stack: under 20,000 active series.

**Never label by**: storefront id or handle, card or link id, email, IP, user agent string, country, source tag, full URL path. All of these are unbounded or belong to seller analytics, which stays in SQLite by design.

**Allowed labels**: route pattern (`/s/[handle]`, bounded by the route table), HTTP method, status code class, span name, enum outcomes (`ok`, `rate_limited`, `budget`, `send_failed`), event kind (`view`, `click`), host and device names from exporters.

**Audit**: in Grafana, Explore → VictoriaMetrics → `topk(20, count by (__name__) ({__name__=~".+"}))`, and `/api/v1/status/tsdb` on VictoriaMetrics for the biggest label values. Run it after any instrumentation change.

**Spanmetrics**: dimensions are limited to `http.request.method`, `http.route`, and `http.response.status_code`; the connector drops spans without a route rather than using the raw path.
