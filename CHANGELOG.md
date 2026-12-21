# Changelog

## 1.0.0

- SLO spec for the course platform: API availability (99.9%), API latency (99% within 500 ms) and web availability at the ingress (99.5%), per environment.
- Generator for Prometheus rules, `PrometheusRule` and dashboard ConfigMap manifests, the Grafana SLO dashboard, the live k3s overlay and the SLO catalog, with a drift check in CI.
- Multi-window, multi-burn-rate page and ticket alerts, and a signal-missing alert for production, with promtool unit tests for fast burn, slow burn, a short outage, per-environment isolation and missing data.
- Alertmanager routing (page, chat, ticket, dead man's switch) with inhibition, checked by amtool route tests.
- Runbook per alert, error budget policy, ADRs, and notes on logs and traces.
- Playground with a traffic simulator and fault scenarios; a read-only load generator for real deployments.
