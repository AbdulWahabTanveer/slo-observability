# 2. Which SLIs, measured where, against which objectives

**Status:** accepted

## Context

The course platform is a Next.js front end that renders pages on the server and calls a Node.js API, which reads Postgres. The API already exports `http_request_duration_seconds` (histogram; labels `app`, `env`, `route`, `method`, `status`; buckets 5 ms to 2.5 s) and leaves health, readiness and `/metrics` out of it. Traefik, the ingress on the live box, exports per-backend request counters.

An SLI should be the ratio of good events to eligible events, measured as close to the user as the data allows, and the objective should be a promise that users would notice being broken.

## Decision

| SLO | Good event | Eligible events | Source | Objective |
|---|---|---|---|---|
| `api-availability` | not a 5xx | every recorded API request | API histogram `_count` | 99.9% |
| `api-latency` | answered within 500 ms | every recorded API request | API histogram, `le="0.5"` bucket | 99% |
| `web-availability` | not a 5xx | page requests to the web backend | Traefik `traefik_service_requests_total` | 99.5% |

All three are grouped by `env`, so prod and dev each have their own budget and alerts, and Alertmanager decides who hears about which ([routing](../../alertmanager/alertmanager.yml)).

Reasons for the details:

- **4xx are good events.** A 404 for an unknown course or a 422 for a bad email is the API doing its job. Counting them would let a crawler burn the budget.
- **Latency counts every request, failures included.** Errors are already charged to availability; excluding them from latency would make a failing service look fast.
- **500 ms, not a percentile.** "99% within 500 ms" can be counted exactly from a bucket boundary and has a budget; "p99 under 500 ms" is an interpolated statistic that cannot be added up over 30 days. Buckets at 250 ms and 1 s allow a tighter or looser line later without changing the app.
- **The web SLI is measured at the edge.** It counts what the user got, including requests no pod answered (Traefik's 502/503/504). When the API's pods drop out of the Service, the API's own metrics go quiet rather than red; the edge still sees the failures. The env label comes from the Traefik service name (`course-<env>-...-web-http@kubernetes`).
- **Objectives.** 99.9% for the API is 43 minutes of full outage a month: strict enough to matter, loose enough for a single-replica dev and a shared demo box. The web front end depends on the API, so its objective is lower (99.5%) and its budget includes the API's. Latency gets 1%: slow is worse than fast but better than broken.

## Not covered, on purpose

- **Correctness and freshness** (did the enrolment get saved?) need application-level checks; a synthetic probe that enrols and reads back would be the next SLI.
- **On EKS**, the ALB replaces Traefik, so the web SLI needs a different source (ALB target metrics through a CloudWatch exporter, or metrics from the Next.js server). The two API SLOs work unchanged.

## Low traffic

At a few requests a minute, one failed request in five minutes is a 5m error ratio of tens of percent, and the 5m window alone would page on it. The long window (1h at 14.4x) protects against single failures: it needs 1.44% of an hour's requests to fail. For environments that are almost idle, the [load generator](../../tools/burn/loadgen.mjs) can keep a steady trickle of read-only requests, which is what the SRE workbook suggests for low-traffic services. Dev is also not covered by `SLOSignalMissing`, so a quiet night is not an alert.
