# Metrics, logs and traces for the course platform

SLOs are built on metrics, because metrics are cheap to keep for 30 days and easy to aggregate. Metrics tell you **that** users are affected and how badly; logs and traces tell you **why**. This page is how the three fit together for this service. The live box runs only the first, for memory reasons ([ADR 0004](adr/0004-live-footprint.md)); the other two are what a production cluster adds.

| | Answers | Here | Cost driver |
|---|---|---|---|
| Metrics | Is it broken, for how many, since when? | Prometheus: API histogram, Traefik counters, `slo:*` recording rules | Number of series (label combinations), not traffic |
| Logs | What exactly failed in this request? | JSON lines from the API and Traefik | Volume of lines |
| Traces | Where did the time go across services? | OpenTelemetry (not on the live box) | Number of spans kept, so sample |

## Metrics

- **RED per route** from the API: `http_request_duration_seconds{route, method, status}`. The `route` label is the pattern (`course`), never the path (`/api/courses/intro-to-go`), so a new course does not create new series. Health and metrics endpoints are not recorded, so probes do not count as traffic.
- **The edge** from Traefik: what the user got, including requests no pod answered.
- **SLOs** as recording rules on top ([rules](../rules/slo-rules.yml)), which keeps every dashboard and alert query to a few series.
- **Exemplars** would link a slow histogram bucket to one trace ID. prom-client supports them; Prometheus needs `--enable-feature=exemplar-storage` and Grafana a trace data source. That is the bridge from "p99 is slow" to "this request was slow, here is why".

## Logs

The API already writes one JSON object per line ([log.js](https://github.com/AbdulWahabTanveer/eks-gitops-platform/blob/main/app/api/src/log.js) in eks-gitops-platform), with `time`, `level`, `msg`, `env`, `version` and per-event fields such as `route` and `err`. Traefik's access log is JSON too. Without a log backend, `kubectl logs ... | jq` is enough to read them, which is what the [runbooks](runbooks) use.

In a cluster with Loki (or CloudWatch Logs on EKS), the same lines are queryable without parsing rules:

```logql
# API errors by route over the last hour
sum by (route) (count_over_time({namespace="course-prod", container="api"} | json | level="error" [1h]))

# Failed page loads at the edge, with the path
{namespace="traefik"} | json | DownstreamStatus >= 500 | line_format "{{.RequestPath}} {{.DownstreamStatus}}"
```

What makes logs useful in an incident:

- **One schema.** The same field names everywhere (`route`, `status`, `env`, `version`), so a query written for one service works for the next.
- **A request ID or trace ID on every line.** That is the join between a log line, a trace and a metric exemplar. The API would add `trace_id` from the active OpenTelemetry span.
- **Levels that mean something.** `error` only for what someone should look at; a 404 is `info`.
- **No personal data.** The API logs the route and the error message, not request bodies, so enrolment emails stay out of the logs.

## Traces

For a request that crosses web → API → Postgres, a trace shows which hop was slow. The OpenTelemetry setup for this stack:

- **SDK in each service.** `@opentelemetry/sdk-node` with the HTTP and `pg` auto-instrumentations for the API, and Next.js's built-in OpenTelemetry support for the web server, so the web's call to the API carries the `traceparent` header and both show up in one trace.
- **An OpenTelemetry Collector** per cluster (a Deployment, or a DaemonSet on bigger clusters), receiving OTLP from the services and exporting to Tempo or Jaeger (or AWS X-Ray on EKS). Services only ever talk OTLP to the collector, so the backend can change without touching them.
- **Tail sampling in the collector.** Keep every trace with an error or slower than 500 ms (the latency SLO's line), and 5 to 10% of the rest. That keeps exactly the traces an SLO alert sends you looking for.
- **Resource attributes** `service.name`, `service.version`, `deployment.environment` match the metric labels (`app`, `version`, `env`), so Grafana can jump from a dashboard to the traces of the same service and version.

Why not on the live box: the collector and a trace backend would add 150 to 300 MiB on a server with about 1 GB free, for a demo with little traffic. The SLOs, which are the point of this repo, need none of it.
