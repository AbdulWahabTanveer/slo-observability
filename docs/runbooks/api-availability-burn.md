# CourseApiAvailabilityBurn

**SLO:** 99.9% of API requests over 30 days do not fail with a 5xx (`api-availability`).
**Labels:** `severity` (`page` or `ticket`), `env`, `slo`.

The API is answering with 5xx faster than the budget allows. The `severity` label tells you how fast:

| severity | Means | Budget gone in |
|---|---|---|
| `page` | 14.4x for an hour (and still in the last 5 minutes), or 6x for six hours (and still in the last 30 minutes) | about 2 days at 14.4x, 5 days at 6x |
| `ticket` | 3x for a day, or 1x for three days | 10 days at 3x; the budget's own pace at 1x |

Exact thresholds per window are in the [SLO catalog](../slo-catalog.md).

## First five minutes (page)

1. **Acknowledge** the page and say in the incident channel that you are on it.
2. **Was it a deploy?** Argo CD → the `course-<env>` Application → History. If the burn started with a sync, [roll back](https://github.com/AbdulWahabTanveer/eks-gitops-platform/blob/main/docs/runbooks/rollback.md) first and investigate after. Rolling back is cheap; a 14.4x burn spends 2% of the month's budget every hour.
3. **Which route?** Grafana "Course Platform: service health" → Requests by route, or:

   ```promql
   sum by (route, status) (rate(http_request_duration_seconds_count{app="course-api", env="prod", status=~"5.."}[5m]))
   ```

4. **What do the errors say?** Logs are one JSON object per line:

   ```bash
   kubectl -n course-prod logs deploy/course-course-platform-api --since=15m | jq -c 'select(.level=="error") | {time, msg, route, err}'
   ```

5. **Is it the database?** `/readyz` pings Postgres, so a database problem also takes pods out of the Service: `kubectl -n course-prod get pods` shows them `0/1 READY`. If the API's own metrics have gone quiet as well, [SLOSignalMissing](slo-signal-missing.md) and [CourseWebAvailabilityBurn](web-availability-burn.md) will be firing too.

## Common causes

| Symptom | Likely cause | Fix |
|---|---|---|
| Started at a sync | Bad release | Roll back, then fix forward with a test |
| `connect ECONNREFUSED` / `timeout` in logs, pods not ready | Postgres down, full, or out of connections | Check the Postgres pod or RDS; restart only after you know why |
| One route only (`enroll`) | A code path or a migration that did not apply | `kubectl -n course-prod logs job/course-course-platform-migrate` |
| Pods restarting, `OOMKilled` | Memory limit too low for the traffic | Raise the limit in `gitops/envs/prod/values.yaml` through a PR |

## Ticket

A slow burn is not urgent, but it is real: at 3x the budget lasts ten days. During working hours, find the route and the error, and fix it like any other bug. If the budget is already below 25%, the [error budget policy](../error-budget-policy.md) applies.

## Afterwards

- Any change made by hand during the incident goes back into Git, or Argo CD will undo it.
- A page that spent more than 5% of the budget gets a short write-up (timeline, cause, fix, what would have caught it earlier).
- If the alert was wrong (fired on something users did not notice), say so in the write-up and change the SLO, not the alert: see [ADR 0002](../adr/0002-sli-choice.md).
