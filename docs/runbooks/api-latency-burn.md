# CourseApiLatencyBurn

Too many requests take longer than 500 ms. The target is 99% within it. A `page` fires at 14.4% slow over an hour or 6% over six hours, a `ticket` at 3% over a day or 1% over three.

1. **Did it start with a deploy?** [Roll back](https://github.com/AbdulWahabTanveer/eks-gitops-platform/blob/main/docs/runbooks/rollback.md) and compare.
2. **Which route?** All of them at once points to the database or the node.

   ```promql
   histogram_quantile(0.99, sum by (route, le) (rate(http_request_duration_seconds_bucket{app="course-api", env="prod"}[5m])))
   ```

3. **Is it CPU?** Check for throttling, then `kubectl -n course-prod get hpa` to see if it's at its maximum. The live server is shared, so look at `kubectl top node` as well.

   ```promql
   sum by (pod) (rate(container_cpu_cfs_throttled_periods_total{namespace="course-prod", container="api"}[5m]))
     / sum by (pod) (rate(container_cpu_cfs_periods_total{namespace="course-prod", container="api"}[5m]))
   ```

4. **Is it the database?** Look for long-running queries in `pg_stat_activity`.

For a ticket, run the query from step 2 over the last day. It's usually one route that got slower as a table grew.
