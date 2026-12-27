# slo-observability

SLOs for a running service, written in one file. A small generator turns that file into Prometheus rules, burn-rate alerts and a Grafana dashboard, and the alerts are unit-tested before they can wake anyone up. This is a reference implementation I built on my own, not client work.

[![ci](https://github.com/AbdulWahabTanveer/slo-observability/actions/workflows/ci.yml/badge.svg)](https://github.com/AbdulWahabTanveer/slo-observability/actions/workflows/ci.yml)

**Live dashboard:** https://grafana.demos.bitsaway.com/d/slo-overview (no login)

The service is the course site from [eks-gitops-platform](https://github.com/AbdulWahabTanveer/eks-gitops-platform). It already exported metrics, so nothing in the app had to change.

| SLO | Target over 30 days | Measured at |
|---|---|---|
| API availability | 99.9% without a 5xx | the API |
| API latency | 99% within 500 ms | the API |
| Web availability | 99.5% without a 5xx | Traefik |

The web one is measured at the ingress. When no pod is ready, no request reaches the app, so its own numbers go quiet and never turn red. The ingress still sees the 503s.

## Start with the tests

[`tests/rules/api-availability.test.yml`](tests/rules/api-availability.test.yml) replays days of fake traffic through the real rules and says who gets told what:

- 20% errors: a page about seven minutes in.
- A five-minute total outage: a page, which clears by itself, and a ticket that stays open.
- 0.5% errors: nobody is woken, and a ticket opens after about 14 hours.

It was the only way I'd trust these alerts. The thresholds look fine on paper whether or not they're right.

## From objective to alert

```mermaid
flowchart LR
  Spec[slo/course-platform.yaml] -->|npm run generate| Rules[rules/slo-rules.yml]
  Spec --> Dash[Grafana dashboard]
  Spec --> K8s[PrometheusRule<br/>+ ConfigMap]
  Spec --> Live[live/ chart values]
  Rules --> Prom[Prometheus] --> AM[Alertmanager]
  AM -->|page, prod| Pager
  AM -->|page, other envs| Chat
  AM -->|ticket| Tickets
```

To change a target, edit the spec, run `npm run generate` and commit the result. CI fails if they don't match. Each alert carries a link to its [runbook](docs/runbooks).

## Break it on your machine

```bash
make playground-up
node tools/burn/burn.mjs fast-burn
```

Compose starts a traffic simulator, Prometheus, Alertmanager, Grafana and a stand-in for the pager. The first page arrives in two or three minutes. [More faults to try](docs/game-day.md).

`make ci` runs every check. It needs Node 24 and Docker.

## What the live one doesn't do

- It has no Alertmanager. The server is small and shared, so alerts show up on the dashboard and go nowhere else.
- Prometheus there keeps two days of data. A panel that says "30d" really covers two.
- The site gets little traffic, so one failed request moves the numbers a lot.
- The generated files in `live/` are [copied to the other repo by hand](live/README.md).

[Decisions](docs/decisions.md) covers the burn-rate windows and why I didn't use Sloth. MIT licensed.
