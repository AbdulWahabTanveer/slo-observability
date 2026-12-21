# SLOSignalMissing

**Labels:** `severity=page`, `env` (prod only), `slo`.

A production SLO has had no data for 10 minutes: `slo:sli_requests:rate5m{slo="<slo>", env="prod"}` does not exist. Burn-rate alerts are computed from that series, so for this SLO **nothing else can fire**. That is why this pages: being blind on production is treated like an outage until shown otherwise.

Inhibition: while this fires, burn alerts for the same `slo` and `env` are held back, because their numbers cannot be trusted.

## Which one is it?

| Situation | What you see | Next step |
|---|---|---|
| The service is down | No pods, or no ready pods: `kubectl -n course-prod get pods`. The web SLO (measured at Traefik) usually burns at the same time. | Treat it as an outage: [incident checklist](https://github.com/AbdulWahabTanveer/eks-gitops-platform/blob/main/docs/runbooks/incident-checklist.md) |
| Scraping broke | Pods are fine, but Prometheus → Status → Targets shows the pods down or missing | Check the `prometheus.io/scrape` annotations, a NetworkPolicy blocking the scrape, or a Prometheus restart |
| The metric changed | Targets are up, but the selector matches nothing: `count(http_request_duration_seconds_count{app="course-api"})` is empty | A release renamed the metric or a label (`app`, `env`, `status`), or Traefik changed its service naming. Fix the app or the query in `slo/course-platform.yaml` |
| Recording rules stopped | Raw metrics exist but `slo:*` series do not | Prometheus → Status → Rule health; a rule file that failed to load shows there |

## Checks

```promql
# Is anything scraped from the API at all?
count by (env) (http_request_duration_seconds_count{app="course-api"})

# And from Traefik for the web app?
count(traefik_service_requests_total{service=~"course-prod-.+-web-.+@kubernetes"})

# Are the SLO rules being evaluated?
count by (slo, env) (slo:sli_requests:rate5m)
```

Dev is allowed to go quiet (it gets no traffic at night), so this alert only covers the environments listed under `signal.envs` in the spec.
