# CourseWebAvailabilityBurn

Traefik returns too many 5xx for the website. The target is 99.5%. This includes requests that never reached a pod, so it's the closest thing here to what visitors see.

If [CourseApiAvailabilityBurn](api-availability-burn.md) fires too, go there first. The pages call the API.

```promql
sum by (code) (rate(traefik_service_requests_total{service=~"course-prod-.+-web-.+@kubernetes"}[5m]))
```

| Code | Meaning | Look at |
|---|---|---|
| 503 | no ready web pods | `kubectl -n course-prod describe pods -l app.kubernetes.io/component=web` |
| 502 | pods crash or drop connections | `kubectl -n course-prod logs deploy/course-course-platform-web --previous` |
| 500 | a page failed to render | the web logs, then the API |
| 504 | too slow for Traefik | API latency |

If it started with a deploy, [roll back](https://github.com/AbdulWahabTanveer/eks-gitops-platform/blob/main/docs/runbooks/rollback.md).

For a slow burn, group the failures by path:

```bash
kubectl -n traefik logs deploy/traefik --since=24h | jq -r 'select(.DownstreamStatus >= 500) | .RequestPath' | sort | uniq -c | sort -rn
```

The environment comes out of Traefik's service name. If namespaces or Services are renamed, fix the regex in `slo/course-platform.yaml`.
