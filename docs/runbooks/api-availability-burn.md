# CourseApiAvailabilityBurn

The API returns 5xx faster than 99.9% allows. A `page` means the month's budget is gone in two to five days at this rate. A `ticket` means ten to thirty.

1. **Did it start with a deploy?** Argo CD, `course-<env>`, History. If so, [roll back](https://github.com/AbdulWahabTanveer/eks-gitops-platform/blob/main/docs/runbooks/rollback.md) first and look for the cause afterwards.
2. **Which route?**

   ```promql
   sum by (route, status) (rate(http_request_duration_seconds_count{app="course-api", env="prod", status=~"5.."}[5m]))
   ```

3. **What does it say?**

   ```bash
   kubectl -n course-prod logs deploy/course-course-platform-api --since=15m | jq -c 'select(.level=="error") | {time, msg, route, err}'
   kubectl -n course-prod get pods
   ```

| You see | Probably |
|---|---|
| `ECONNREFUSED` or timeouts, pods `0/1` ready | Postgres. `/readyz` pings it, so its trouble takes the API pods out too. |
| Only one route fails | A code path, or a migration that didn't run: `kubectl -n course-prod logs job/course-course-platform-migrate` |
| Restarts with `OOMKilled` | The memory limit in `gitops/envs/prod/values.yaml` |

Put manual changes into Git afterwards, or Argo CD reverts them.
