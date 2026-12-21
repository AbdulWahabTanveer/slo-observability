# CourseWebAvailabilityBurn

**SLO:** 99.5% of page requests to the web front end, as Traefik sees them, are not 5xx (`web-availability`).
**Labels:** `severity` (`page` or `ticket`), `env`, `slo`.

This SLI is measured at the ingress, not in the app, so it also counts requests that never reached a pod: no ready pods (Traefik answers 503), a pod that crashed mid-request (502), or a timeout (504). That makes it the alert most likely to fire in a real outage, and the one that tells you what users actually saw.

## First five minutes (page)

1. **Is the API burning too?** The pages are rendered on the server and call the API. If [CourseApiAvailabilityBurn](api-availability-burn.md) is also firing, start there; this alert is the consequence.
2. **Which status codes?**

   ```promql
   sum by (code) (rate(traefik_service_requests_total{service=~"course-prod-.+-web-.+@kubernetes"}[5m]))
   ```

   - **503**: no ready web pods. `kubectl -n course-prod get pods -l app.kubernetes.io/component=web` and `describe` the ones not ready.
   - **502**: pods crashing or closing connections. `kubectl -n course-prod get pods` for restarts; `kubectl -n course-prod logs deploy/course-course-platform-web --previous`.
   - **500**: the app itself fails a render, usually because an API call failed. Check the web logs and the API.
   - **504**: renders slower than Traefik's timeout; look at the API's latency.
3. **Was it a deploy?** Argo CD → `course-<env>` → History, and [roll back](https://github.com/AbdulWahabTanveer/eks-gitops-platform/blob/main/docs/runbooks/rollback.md) if the timing matches.
4. **Is Traefik itself healthy?** `kubectl -n traefik get pods`; Traefik's access log is JSON: `kubectl -n traefik logs deploy/traefik --since=10m | jq -c 'select(.DownstreamStatus >= 500) | {RequestPath, DownstreamStatus, ServiceName}'`.

## Ticket

A slow burn at the edge often comes from rolling updates that drop connections (missing graceful shutdown or a too-short `terminationGracePeriodSeconds`) or from one page that fails for one kind of input. Group the 5xx by `RequestPath` in Traefik's access log over a day.

## If the numbers look wrong

The env label is parsed from Traefik's service name, `<namespace>-<service>-<port>@kubernetes`. If the course platform's namespaces or Service names change, update the regex in `slo/course-platform.yaml`; [SLOSignalMissing](slo-signal-missing.md) fires when the selector stops matching anything in prod.
