# CourseApiLatencyBurn

**SLO:** 99% of API requests over 30 days are answered within 500 ms (`api-latency`).
**Labels:** `severity` (`page` or `ticket`), `env`, `slo`.

Too many requests are slower than 500 ms. At the page threshold, 14.4% or more of requests in the last hour (and the last 5 minutes) were slow; at the ticket threshold, 3% over a day or 1% over three days. Exact numbers are in the [SLO catalog](../slo-catalog.md).

Slow is not broken, so this SLO has a bigger budget (1%) than availability (0.1%). A latency page still means a large share of users are waiting.

## First five minutes (page)

1. **Was it a deploy?** Argo CD → `course-<env>` → History. A slower query in a new release is the most common cause; [roll back](https://github.com/AbdulWahabTanveer/eks-gitops-platform/blob/main/docs/runbooks/rollback.md) and compare.
2. **Which route is slow?**

   ```promql
   histogram_quantile(0.99, sum by (route, le) (rate(http_request_duration_seconds_bucket{app="course-api", env="prod"}[5m])))
   ```

3. **Is it CPU?** Throttled pods are slow pods:

   ```promql
   sum by (pod) (rate(container_cpu_cfs_throttled_periods_total{namespace="course-prod", container="api"}[5m]))
     / sum by (pod) (rate(container_cpu_cfs_periods_total{namespace="course-prod", container="api"}[5m]))
   ```

   If throttling is high and the HPA is at its maximum (`kubectl -n course-prod get hpa`), raise `maxReplicas` or the CPU limit through a PR.
4. **Is it the database?** Slow queries show up on every route at once. On RDS, check Performance Insights; in-cluster, `kubectl -n course-prod exec` into Postgres and look at `pg_stat_activity` for long-running queries.
5. **Is it the node?** On the single-node live box, other workloads share the CPU. `kubectl top node` and `kubectl top pods -A`.

## Ticket

A steady 3 to 4% of slow requests usually means one route degraded over time (a table that grew without an index, a list without a limit). Find it with the query in step 2 over the last day, fix it, and add the route to a load test if it has none.

## Afterwards

If 500 ms turns out to be the wrong line (users complain at 300 ms, or nobody notices at 1 s), change the objective in `slo/course-platform.yaml` and note why in [ADR 0002](../adr/0002-sli-choice.md). The histogram has buckets at 250 ms and 1 s, so either is an exact count.
