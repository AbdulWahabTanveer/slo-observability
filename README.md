# slo-observability

**Observability and SLOs as code** for a real service: objectives written once, generated into Prometheus recording rules, multi-window multi-burn-rate alerts, error budgets and Grafana dashboards, and every alert proven by unit tests in CI before it can page anyone.

[![ci](https://github.com/AbdulWahabTanveer/slo-observability/actions/workflows/ci.yml/badge.svg)](https://github.com/AbdulWahabTanveer/slo-observability/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

This is a reference project: a working example of how I set up SLOs and alerting for a team, not a product.

The service is the course platform from [eks-gitops-platform](https://github.com/AbdulWahabTanveer/eks-gitops-platform) (Next.js front end, Node.js API, Postgres), which already exports RED metrics. This repo adds the reliability layer on top, without changing the app.

## See it running

| | |
|---|---|
| SLO dashboard on the live demo (read-only, no login) | https://grafana.demos.bitsaway.com/d/slo-overview |
| The same on your machine, with faults you can inject | `make playground-up`, then `node tools/burn/burn.mjs fast-burn` ([game day](docs/game-day.md)) |

## What it covers

| Area | How |
|---|---|
| SLOs as code | One spec, [`slo/course-platform.yaml`](slo/course-platform.yaml): API availability 99.9%, API latency 99% within 500 ms, web availability at the ingress 99.5%, per environment. A small generator writes everything else and CI fails on drift ([ADR 0001](docs/adr/0001-slos-as-code-generator.md)). |
| SLIs | Good events over eligible events, from the API's own histogram and from Traefik at the edge, so requests no pod answered still count ([ADR 0002](docs/adr/0002-sli-choice.md)). |
| Alerting | Google SRE workbook burn-rate alerts: page on 1h/5m at 14.4x or 6h/30m at 6x, ticket on 1d/2h at 3x or 3d/6h at 1x, plus a page when a production SLO goes blind ([ADR 0003](docs/adr/0003-burn-rate-windows.md)). |
| Tests | 13 `promtool test rules` scenarios replaying days of synthetic traffic: healthy, fast burn, a short outage that clears, slow burn, dev isolated from prod, missing data. Plus generator unit tests and amtool route tests. |
| Error budgets | Recorded remaining budget per SLO and environment, an [error budget policy](docs/error-budget-policy.md) that says what changes at 50%, 25% and 0%. |
| Dashboards | Generated Grafana dashboard: budget remaining, burn rate per window against the alert lines, SLI over time with traffic, firing alerts. Every query is parsed by promtool and checked against the recorded series. |
| Routing | [Alertmanager](alertmanager/alertmanager.yml): prod pages to the pager and chat, other environments to chat, slow burns to tickets, page-inhibits-ticket, dead man's switch. |
| Runbooks | One per alert, linked from its `runbook_url` ([runbooks](docs/runbooks)). |
| Deployment | Plain rule file, `PrometheusRule` and dashboard ConfigMap for kube-prometheus-stack (validated with kubeconform), and a zero-footprint overlay for the live k3s box ([live/](live/README.md), [ADR 0004](docs/adr/0004-live-footprint.md)). |
| Logs and traces | How structured logs and OpenTelemetry traces fit with the metrics, and why the live box only runs metrics ([three pillars](docs/three-pillars.md)). |

## Ten-minute tour for reviewers

1. [`slo/course-platform.yaml`](slo/course-platform.yaml): the whole policy in 90 lines.
2. [`docs/slo-catalog.md`](docs/slo-catalog.md): what it means in numbers (generated).
3. [`tests/rules/api-availability.test.yml`](tests/rules/api-availability.test.yml): what pages, what opens a ticket, and what stays quiet.
4. [`rules/slo-rules.yml`](rules/slo-rules.yml): the generated rules, readable without the generator.
5. [`alertmanager/alertmanager.yml`](alertmanager/alertmanager.yml) and its [route tests](alertmanager/routes.test).
6. [`docs/runbooks/api-availability-burn.md`](docs/runbooks/api-availability-burn.md) and the [error budget policy](docs/error-budget-policy.md).
7. [`docs/adr/`](docs/adr): the decisions and what they cost.

## How it fits together

```mermaid
flowchart LR
  Spec[slo/course-platform.yaml] -->|npm run generate| Rules[rules/slo-rules.yml]
  Spec --> Dash[dashboards/slo-overview.json]
  Spec --> K8s[deploy/kubernetes<br/>PrometheusRule + ConfigMap]
  Spec --> Live[live/<br/>chart value files]
  Spec --> Cat[docs/slo-catalog.md]
  Rules -->|promtool test rules| Tests[tests/rules]
  API[course API<br/>http_request_duration_seconds] --> Prom[Prometheus]
  Edge[Traefik<br/>traefik_service_requests_total] --> Prom
  Rules --> Prom
  Prom -->|slo:* series| Grafana
  Prom -->|burn-rate alerts| AM[Alertmanager]
  AM -->|prod page| Pager & Chat
  AM -->|ticket| Tickets
```

What a recorded SLO looks like, for each SLO and environment:

```
slo:sli_requests:rate5m              eligible events per second
slo:sli_errors:rate5m                bad events per second (0, not absent, when nothing failed)
slo:sli_error:ratio_rate{5m..30d}    error ratio over 5m, 30m, 1h, 2h, 6h, 1d, 3d and the 30-day period
slo:error_budget_remaining:ratio     1 = untouched, 0 = spent
```

Windows up to 6 hours read the raw counters; 1d, 3d and 30d average the recorded 5-minute rates, so a 30-day budget costs one series per SLO instead of a 30-day range over every raw series.

## Repository layout

```
slo/                 The SLO spec: the only hand-written source of objectives and windows
generator/           Node.js generator (one dependency) and its outputs list
rules/               Generated Prometheus rule file
dashboards/          Generated Grafana dashboard
deploy/kubernetes/   Generated PrometheusRule and dashboard ConfigMap, plus a kustomization
live/                Generated value files for the live k3s box's prometheus and grafana charts
tests/rules/         promtool unit tests for every alert
alertmanager/        Routing, inhibition and route tests
tools/burn/          Traffic simulator, fault scenarios, notification sink, read-only load generator
playground/          Docker Compose: simulator, Prometheus, Alertmanager, Grafana
scripts/             What CI runs: rule tests, route tests, schema checks, live chart rendering
docs/                ADRs, runbooks, error budget policy, catalog, game day, logs and traces
```

## Run the checks

Needs Node.js 24 and Docker. promtool, amtool, kubeconform and helm run from pinned images ([`scripts/tools.sh`](scripts/tools.sh)), so nothing else needs installing.

```bash
make ci                  # everything below
make check               # generated files match the spec
make test                # generator and simulator unit tests
make test-rules          # promtool check + 13 rule unit test scenarios + dashboard query parsing
make test-alertmanager   # amtool check-config + route tests
make validate-k8s        # kubeconform on the PrometheusRule and ConfigMap
make validate-live       # render the live box's charts with the overlay and check what they load
```

To change an objective: edit the spec, `npm run generate`, update the tests that move, commit both.

## Docs

- Decisions: [SLOs as code](docs/adr/0001-slos-as-code-generator.md) · [SLI choice](docs/adr/0002-sli-choice.md) · [Burn-rate windows](docs/adr/0003-burn-rate-windows.md) · [Live footprint](docs/adr/0004-live-footprint.md)
- Runbooks: [API availability](docs/runbooks/api-availability-burn.md) · [API latency](docs/runbooks/api-latency-burn.md) · [Web availability](docs/runbooks/web-availability-burn.md) · [Signal missing](docs/runbooks/slo-signal-missing.md)
- [SLO catalog](docs/slo-catalog.md) · [Error budget policy](docs/error-budget-policy.md) · [Game day](docs/game-day.md) · [Metrics, logs and traces](docs/three-pillars.md) · [Live overlay](live/README.md)

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). Security reports: [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Abdul Wahab Tanveer
