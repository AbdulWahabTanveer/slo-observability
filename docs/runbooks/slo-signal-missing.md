# SLOSignalMissing

A production SLO has had no data for ten minutes. Its other alerts can't fire until this is fixed, so assume an outage until you've ruled it out.

First: `kubectl -n course-prod get pods`, and open the site.

Then find where the data stops:

```promql
# scraped at all?
count by (env) (http_request_duration_seconds_count{app="course-api"})
count(traefik_service_requests_total{service=~"course-prod-.+-web-.+@kubernetes"})
# recorded?
count by (slo, env) (slo:sli_requests:rate5m)
```

| You find | Then |
|---|---|
| No ready pods | It's an outage. [Roll back](https://github.com/AbdulWahabTanveer/eks-gitops-platform/blob/main/docs/runbooks/rollback.md) if a deploy caused it. |
| Pods fine, target down in Prometheus | Scrape annotations, or a NetworkPolicy |
| Target up, first queries empty | A metric or label was renamed. Fix the app, or the query in `slo/course-platform.yaml`. |
| Raw metrics but no `slo:` series | Prometheus, Status, Rule health |

While this fires, Alertmanager holds back the burn alerts for the same SLO. Only production is covered, because dev is often idle.
